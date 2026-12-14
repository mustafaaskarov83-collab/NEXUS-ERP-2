import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const ALLOWED = new Set(["application/pdf", "image/jpeg", "image/png"]);
const CONSENT_VERSION = "candidate-consent-test-v1";

function clean(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}
function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function validFileSignature(bytes: Uint8Array, mime: string): boolean {
  if (mime === "application/pdf") return new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
  if (mime === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
  return false;
}
function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const length = Number(req.headers.get("content-length") || 0);
  if (length > 20 * 1024 * 1024) return json({ error: "Размер отправляемых данных слишком большой." }, 413);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return json({ error: "Server configuration unavailable" }, 500);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const action = clean(body.action, 30);

  if (action === "submit") {
    if (clean(body.website, 200)) return json({ error: "Не удалось отправить заявку." }, 400);
    const familyName = clean(body.family_name, 160);
    const givenName = clean(body.given_name, 160);
    const middleName = clean(body.middle_name, 160);
    const email = clean(body.contact_email, 254).toLowerCase();
    const phone = clean(body.contact_phone, 64);
    const desiredPosition = clean(body.desired_position, 160);
    const message = clean(body.message, 2000);
    const submittedPersonal = body.personal_data && typeof body.personal_data === "object" && !Array.isArray(body.personal_data)
      ? body.personal_data as Record<string, unknown> : {};
    const personalData = {
      birth_date: clean(submittedPersonal.birth_date, 10) || null,
      tax_id: clean(submittedPersonal.tax_id, 32) || null,
      gender: clean(submittedPersonal.gender, 20) || null,
      id_document_type: clean(submittedPersonal.id_document_type, 40) || null,
      id_document_series: clean(submittedPersonal.id_document_series, 32) || null,
      id_document_number: clean(submittedPersonal.id_document_number, 64) || null,
      id_document_issuer: clean(submittedPersonal.id_document_issuer, 300) || null,
      id_document_issue_date: clean(submittedPersonal.id_document_issue_date, 10) || null,
      phone_primary: phone || clean(submittedPersonal.phone_primary, 64) || null,
      phone_additional: clean(submittedPersonal.phone_additional, 64) || null,
      email,
      registration_address: clean(submittedPersonal.registration_address, 1000) || null,
      actual_address: clean(submittedPersonal.actual_address, 1000) || null,
    };
    const validDate = (value: string | null) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + "T00:00:00Z")) && new Date(value + "T00:00:00Z").toISOString().slice(0,10) === value;
    if (!validDate(personalData.birth_date) || !validDate(personalData.id_document_issue_date) ||
        (personalData.birth_date && personalData.birth_date > new Date().toISOString().slice(0,10)) ||
        (personalData.id_document_issue_date && personalData.id_document_issue_date > new Date().toISOString().slice(0,10))) {
      return json({ error: "Перевірте дати в особистих даних." }, 400);
    }
    if (personalData.gender && !["female","male","other"].includes(personalData.gender)) return json({ error: "Некоректне значення статі." }, 400);
    if (personalData.id_document_type && !["id_card","passport_booklet","international_passport","other"].includes(personalData.id_document_type)) return json({ error: "Некоректний тип документа." }, 400);
    if (!familyName || !givenName || !isEmail(email) || body.consent !== true) {
      return json({ error: "Заполните имя, фамилию, корректную электронную почту и подтвердите согласие." }, 400);
    }

    const files = Array.isArray(body.files) ? body.files : [];
    const allowedDocumentTypes = new Set(["resume","signed_application","identity_document","tax_number","education","work_experience","military_registration","other"]);
    if (files.length > 7) return json({ error: "Можна додати не більше семи файлів." }, 400);
    const documentTypes = new Set<string>();
    for (const item of files) {
      if (!item || typeof item !== "object") return json({ error: "Некорректный файл." }, 400);
      const file = item as Record<string, unknown>;
      const documentType = clean(file.document_type, 40);
      if (!allowedDocumentTypes.has(documentType) || documentTypes.has(documentType)) return json({ error: "Перевірте типи документів: кожен пункт може містити один файл." }, 400);
      documentTypes.add(documentType);
      if (!ALLOWED.has(clean(file.mime_type, 80))) return json({ error: "Разрешены только PDF, JPG и PNG." }, 400);
      if (typeof file.data_base64 !== "string" || file.data_base64.length > 3 * 1024 * 1024) return json({ error: "Файл слишком большой." }, 400);
    }
    if (!documentTypes.has("resume") || !documentTypes.has("signed_application")) {
      return json({ error: "Додайте обов’язкові документи: резюме та підписану заяву." }, 400);
    }

    const { data: tenantId, error: tenantError } = await admin.rpc("nexus_candidate_portal_tenant_id");
    if (tenantError || !tenantId) return json({ error: "Портал временно не настроен для приёма заявок." }, 503);

    const rawToken = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const tokenHash = await sha256(rawToken);
    const { data: created, error: createError } = await admin.rpc("nexus_candidate_create", {
      p_tenant_id: tenantId,
      p_family_name: familyName,
      p_given_name: givenName,
      p_middle_name: middleName || null,
      p_contact_email: email,
      p_contact_phone: phone || null,
      p_desired_position: desiredPosition || null,
      p_message: message || null,
      p_tracking_token_hash: tokenHash,
      p_consent_version: CONSENT_VERSION,
      p_military_registration_category: clean(body.military_registration_category, 40) || "unknown",
      p_military_registration_status: clean(body.military_registration_status, 40) || "unknown",
      p_personal_data: personalData,
    });
    if (createError || !created?.id) {
      console.error("[candidate-portal] candidate create failed", {
        code: createError?.code || null,
        message: createError?.message || "RPC returned no application id",
        details: createError?.details || null,
        hint: createError?.hint || null,
      });
      return json({ error: "Не удалось сохранить заявку. Проверьте введённые данные или попробуйте позже.", error_code: createError?.code || "CREATE_FAILED" }, 500);
    }

    const uploaded: Array<{ file_name: string; mime_type: string; size_bytes: number }> = [];
    let uploadWarning = false;
    for (const item of files) {
      const file = item as Record<string, unknown>;
      const mime = clean(file.mime_type, 80);
      const name = clean(file.file_name, 180) || "document";
      let bytes: Uint8Array;
      try { bytes = decodeBase64(String(file.data_base64)); } catch { uploadWarning = true; continue; }
      if (!bytes.length || bytes.length > MAX_FILE_BYTES || !validFileSignature(bytes, mime)) { uploadWarning = true; continue; }
      const ext = mime === "application/pdf" ? "pdf" : mime === "image/jpeg" ? "jpg" : "png";
      const path = `${tenantId}/${created.id}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await admin.storage.from("candidate-documents").upload(path, new Blob([bytes], { type: mime }), {
        contentType: mime, upsert: false,
      });
      if (uploadError) { uploadWarning = true; continue; }
      const { error: metaError } = await admin.rpc("nexus_candidate_add_file", {
        p_tenant_id: tenantId,
        p_application_id: created.id,
        p_file_name: name,
        p_mime_type: mime,
        p_size_bytes: bytes.length,
        p_storage_path: path,
        p_document_type: clean(file.document_type, 40),
      });
      if (metaError) {
        await admin.storage.from("candidate-documents").remove([path]);
        uploadWarning = true;
        continue;
      }
      uploaded.push({ file_name: name, mime_type: mime, size_bytes: bytes.length });
    }

    return json({
      success: true,
      application_number: created.application_number,
      access_token: rawToken,
      uploaded_files: uploaded.length,
      upload_warning: uploadWarning,
      message: "Заявка принята. Сохраните индивидуальную ссылку для проверки статуса.",
    });
  }

  if (action === "status") {
    const accessToken = clean(body.access_token, 200);
    if (accessToken.length < 30) return json({ error: "Ссылка доступа недействительна." }, 400);
    const { data, error } = await admin.rpc("nexus_candidate_status", { p_tracking_token_hash: await sha256(accessToken) });
    if (error || !data?.success) return json({ error: "Заявка не найдена. Проверьте индивидуальную ссылку." }, 404);
    return json({ success: true, application: data });
  }

  if (["hr_list", "hr_update", "hr_files", "hr_military_data", "hr_transfer_documents"].includes(action)) {
    const authorization = req.headers.get("Authorization") || "";
    const jwt = authorization.replace(/^Bearer\s+/i, "");
    if (!jwt || jwt === authorization) return json({ error: "Требуется вход в HR." }, 401);
    const { data: authData, error: authError } = await admin.auth.getUser(jwt);
    if (authError || !authData.user) return json({ error: "Сеанс недействителен." }, 401);

    const userClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });

    const tenantId = clean(body.tenant_id, 64);
    if (action === "hr_list") {
      const { data, error } = await userClient.rpc("nexus_hr_candidate_list", { p_tenant_id: tenantId });
      if (error) return json({ error: error.code === "42501" ? "Недостаточно прав для просмотра заявок." : "Не удалось загрузить заявки." }, error.code === "42501" ? 403 : 400);
      return json(data || { success: true, applications: [] });
    }

    const applicationId = clean(body.application_id, 64);
    if (action === "hr_transfer_documents") {
      if (!/^[0-9a-f-]{36}$/i.test(applicationId)) {
        return json({ error: "Некорректная заявка кандидата." }, 400);
      }
      const { data: contextData, error: contextError } = await userClient.rpc("nexus_hr_candidate_transfer_context", {
        p_tenant_id: tenantId, p_application_id: applicationId,
      });
      if (contextError || !contextData?.success) {
        return json({ error: contextError?.message || "Не удалось определить трудоустройство сотрудника." }, contextError?.code === "42501" ? 403 : 400);
      }
      const employeeId = String(contextData.employee_id || "");
      const employmentId = String(contextData.employment_id || "");
      const companyId = String(contextData.company_id || "");
      if ((body.employee_id && String(body.employee_id) !== employeeId) ||
          (body.employment_id && String(body.employment_id) !== employmentId) ||
          (body.company_id && String(body.company_id) !== companyId)) {
        return json({ error: "Переданные данные не совпадают с кадровой записью сотрудника." }, 400);
      }
      const { data: paths, error: pathsError } = await userClient.rpc("nexus_hr_candidate_attachment_paths", {
        p_tenant_id: tenantId, p_application_id: applicationId,
      });
      if (pathsError) return json({ error: pathsError.code === "42501" ? "Недостаточно прав для переноса документов." : pathsError.message }, pathsError.code === "42501" ? 403 : 400);

      const typeMap: Record<string, { code: string; title: string }> = {
        resume: { code: "employee_resume", title: "Резюме кандидата" },
        signed_application: { code: "employee_signed_application", title: "Подписанное заявление кандидата" },
        identity_document: { code: "employee_identity_document", title: "Документ, удостоверяющий личность" },
        tax_number: { code: "employee_tax_number", title: "Документ РНОКПП" },
        education: { code: "employee_education_document", title: "Документ об образовании" },
        work_experience: { code: "employee_experience_document", title: "Документ о трудовом стаже" },
        other: { code: "employee_supporting_document", title: "Дополнительный документ кандидата" },
      };
      const results: Array<{ file_name: string; status: string; reason?: string }> = [];
      for (const file of paths?.files || []) {
        const mapped = typeMap[String(file.document_type || "")];
        if (!mapped) {
          results.push({ file_name: String(file.file_name || "Файл"), status: "skipped", reason: "Тип файла не поддерживается для автоматического переноса." });
          continue;
        }
        const mime = String(file.mime_type || "").toLowerCase();
        if (!ALLOWED.has(mime) || Number(file.size_bytes) < 1 || Number(file.size_bytes) > 20 * 1024 * 1024) {
          results.push({ file_name: String(file.file_name || "Файл"), status: "error", reason: "Формат или размер файла не прошёл проверку." });
          continue;
        }
        const { data: registered, error: registerError } = await admin.rpc("nexus_documents_create_candidate", {
          p_tenant_id: tenantId,
          p_actor_user_id: authData.user.id,
          p_application_id: applicationId,
          p_source_file_id: file.id,
          p_company_id: companyId,
          p_employee_id: employeeId,
          p_employment_id: employmentId,
          p_type_code: mapped.code,
          p_title: mapped.title,
          p_file_name: file.file_name,
          p_mime_type: mime,
          p_size_bytes: Number(file.size_bytes),
        });
        if (registerError || !registered?.success || !registered?.document_id) {
          results.push({ file_name: String(file.file_name || "Файл"), status: "error", reason: registerError?.message || "Не удалось зарегистрировать документ." });
          continue;
        }
        if (registered.has_file) {
          results.push({ file_name: String(file.file_name || "Файл"), status: "already_transferred" });
          continue;
        }

        const { data: sourceBlob, error: downloadError } = await admin.storage.from("candidate-documents").download(file.storage_path);
        if (downloadError || !sourceBlob) {
          results.push({ file_name: String(file.file_name || "Файл"), status: "error", reason: "Не удалось прочитать исходный файл кандидата." });
          continue;
        }
        if (sourceBlob.size !== Number(file.size_bytes) || (sourceBlob.type && sourceBlob.type.toLowerCase() !== mime)) {
          results.push({ file_name: String(file.file_name || "Файл"), status: "error", reason: "Размер или MIME-тип исходного файла не совпадает с реестром кандидата." });
          continue;
        }
        const safeName = String(file.file_name || "document").normalize("NFKD")
          .replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-120) || "document";
        const targetPath = `${tenantId}/${registered.document_id}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await admin.storage.from("nexus-documents").upload(targetPath, sourceBlob, {
          contentType: mime, upsert: false,
        });
        if (uploadError) {
          results.push({ file_name: String(file.file_name || "Файл"), status: "error", reason: "Не удалось сохранить файл в защищённом архиве документов." });
          continue;
        }
        const { data: version, error: versionError } = await admin.rpc("nexus_documents_register_version", {
          p_tenant_id: tenantId,
          p_actor_user_id: authData.user.id,
          p_document_id: registered.document_id,
          p_file_name: String(file.file_name || safeName).slice(0, 255),
          p_mime_type: mime,
          p_size_bytes: Number(file.size_bytes),
          p_storage_path: targetPath,
          p_change_note: "Перенос из портала кандидатов; исходный файл сохранён.",
        });
        if (versionError || !version?.success) {
          await admin.storage.from("nexus-documents").remove([targetPath]);
          results.push({ file_name: String(file.file_name || "Файл"), status: "error", reason: versionError?.message || "Не удалось зарегистрировать версию файла." });
          continue;
        }
        results.push({ file_name: String(file.file_name || "Файл"), status: "transferred" });
      }
      const transferred = results.filter(x => x.status === "transferred" || x.status === "already_transferred").length;
      const errors = results.filter(x => x.status === "error").length;
      return json({ success: errors === 0, transferred, errors, total: results.length, results });
    }

    if (action === "hr_military_data") {
      const { data, error } = await userClient.rpc("nexus_hr_candidate_military_data", { p_tenant_id: tenantId, p_application_id: applicationId });
      if (error) return json({ error: error.code === "42501" ? "Недостаточно прав для просмотра сведений воинского учёта." : "Не удалось загрузить сведения воинского учёта." }, error.code === "42501" ? 403 : 400);
      const files = [];
      for (const file of data?.files || []) {
        const { data: signed, error: signedError } = await admin.storage.from("candidate-documents").createSignedUrl(file.storage_path, 300);
        if (!signedError && signed?.signedUrl) files.push({ ...file, url: signed.signedUrl });
      }
      return json({ success: true, registration_category: data?.registration_category || "unknown", registration_status: data?.registration_status || "unknown", files });
    }
    if (action === "hr_update") {
      const status = clean(body.status, 40);
      const { data, error } = await userClient.rpc("nexus_hr_candidate_update", {
        p_tenant_id: tenantId,
        p_application_id: applicationId,
        p_status: status,
        p_public_status_message: clean(body.public_status_message, 1000) || null,
        p_internal_note: clean(body.internal_note, 2000) || null,
      });
      if (error) return json({ error: error.code === "42501" ? "Недостаточно прав для изменения статуса." : "Не удалось обновить заявку." }, error.code === "42501" ? 403 : 400);
      return json(data || { success: true });
    }

    const { data: paths, error: pathsError } = await userClient.rpc("nexus_hr_candidate_attachment_paths", {
      p_tenant_id: tenantId, p_application_id: applicationId,
    });
    if (pathsError) return json({ error: pathsError.code === "42501" ? "Недостаточно прав для просмотра документов." : "Не удалось получить документы." }, pathsError.code === "42501" ? 403 : 400);
    const files = [];
    for (const file of paths?.files || []) {
      const { data: signed, error: signedError } = await admin.storage.from("candidate-documents").createSignedUrl(file.storage_path, 300);
      if (!signedError && signed?.signedUrl) files.push({ ...file, url: signed.signedUrl });
    }
    return json({ success: true, files });
  }

  return json({ error: "Unknown action" }, 400);
});
