import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });


function cleanText(value: unknown, max = 255): string {
  return String(value ?? "").trim().slice(0, max);
}
function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function validFileSignature(bytes: Uint8Array, mime: string): boolean {
  if (mime === "application/pdf") return new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
  if (mime === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (Number(req.headers.get("content-length") || 0) > 4 * 1024 * 1024) return json({ error: "Файл слишком большой." }, 413);
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Authentication required" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const tenantId = String(body.tenant_id ?? "");
  const employeeId = String(body.employee_id ?? "");
  const action = String(body.action ?? "get");
  if (!uuid.test(tenantId) || !uuid.test(employeeId)) return json({ error: "Valid tenant_id and employee_id are required" }, 400);

  if (action === "get") {
    const { data, error } = await admin.rpc("nexus_hr_get_employee_card", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId
    });
    if (error) {
      const denied = error.code === "42501", missing = error.code === "P0002";
      return json({ error: denied ? "Нет прав на просмотр полной кадровой карточки." : missing ? "Сотрудник не найден." : "Не удалось загрузить карточку сотрудника." }, denied ? 403 : missing ? 404 : 400);
    }
    return json(data ?? { success: false, error: "Empty response" });
  }

  if (action === "update") {
    const personalData = body.personal_data;
    if (!personalData || typeof personalData !== "object" || Array.isArray(personalData)) return json({ error: "personal_data must be an object" }, 400);
    const { data, error } = await admin.rpc("nexus_hr_update_employee_card", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId,
      p_personal_data: personalData, p_notes: body.notes == null ? null : String(body.notes),
      p_reason: body.reason == null ? null : String(body.reason)
    });
    if (error) {
      const denied = error.code === "42501", missing = error.code === "P0002";
      return json({ error: denied ? "Нет прав на изменение кадровой карточки." : missing ? "Сотрудник не найден." : "Не удалось сохранить изменения. Проверьте даты и введённые данные." }, denied ? 403 : missing ? 404 : 400);
    }
    return json(data ?? { success: false, error: "Empty response" });
  }

  if (action === "update_employment") {
    const employmentId = String(body.employment_id ?? "");
    if (!uuid.test(employmentId)) return json({ error: "Valid employment_id is required" }, 400);
    const employmentData = body.employment_data;
    if (!employmentData || typeof employmentData !== "object" || Array.isArray(employmentData)) return json({ error: "employment_data must be an object" }, 400);
    const referenceKeys = ["department_id", "position_id", "region_id", "city_id", "department_code_id", "project_id"];
    const referenceData: Record<string, unknown> = {};
    const regularEmploymentData: Record<string, unknown> = { ...(employmentData as Record<string, unknown>) };
    for (const key of referenceKeys) {
      if (Object.prototype.hasOwnProperty.call(regularEmploymentData, key)) {
        referenceData[key] = regularEmploymentData[key];
        delete regularEmploymentData[key];
      }
    }
    const { data, error } = await admin.rpc("nexus_hr_update_employment_with_references", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employment_id: employmentId,
      p_employment_data: regularEmploymentData, p_reference_data: referenceData,
      p_effective_date: body.effective_date ? String(body.effective_date) : null,
      p_reason: body.reason == null ? null : String(body.reason)
    });
    if (error) {
      const denied = error.code === "42501", missing = error.code === "P0002";
      return json({ error: error.message || (denied ? "Недостаточно прав для изменения трудоустройства." : missing ? "Трудоустройство не найдено." : "Не удалось сохранить трудоустройство.") }, denied ? 403 : missing ? 404 : 400);
    }
    // After the transactional employment update, report any selected org
    // dimension that has no company-scoped staffing norm. Missing norms are
    // permissive by policy; this is a warning, not a rejection.
    const { data: employment } = await admin.schema("hr").from("employments")
      .select("tenant_id,company_id,org_department,org_position,org_region,org_city,org_department_code,org_project")
      .eq("tenant_id", tenantId).eq("id", employmentId).maybeSingle();
    const capacityWarnings: { dimension: string; label: string; value: string; message: string }[] = [];
    if (employment?.company_id) {
      const { data: norms } = await admin.schema("hr").from("org_structure_staffing_norms")
        .select("dimension,value").eq("tenant_id", tenantId).eq("company_id", employment.company_id);
      const configured = new Set((norms || []).map((item: {dimension:string;value:string}) => item.dimension + "|" + item.value));
      const dimensions = [
        ["department", "Отдел", employment.org_department],
        ["position", "Должность", employment.org_position],
        ["region", "Регион", employment.org_region],
        ["city", "Город", employment.org_city],
        ["department_code", "Код отдела", employment.org_department_code],
        ["project", "Проект", employment.org_project],
      ] as const;
      for (const [dimension, label, rawValue] of dimensions) {
        const value = String(rawValue ?? "").trim();
        if (value && !configured.has(dimension + "|" + value)) {
          capacityWarnings.push({
            dimension, label, value,
            message: label + " «" + value + "»: штатный норматив не задан; оформление разрешено без контроля ёмкости."
          });
        }
      }
    }
    const response = data && typeof data === "object" ? { ...(data as Record<string, unknown>), capacity_warnings: capacityWarnings } : { success: true, capacity_warnings: capacityWarnings };
    return json(response);
  }

  if (action === "military_profile_update") {
    const militaryData = body.military_data;
    if (!militaryData || typeof militaryData !== "object" || Array.isArray(militaryData)) return json({ error: "military_data must be an object" }, 400);
    const { data, error } = await admin.rpc("nexus_hr_save_employee_military_profile", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId,
      p_data: militaryData, p_reason: body.reason == null ? null : String(body.reason)
    });
    if (error) {
      const denied = error.code === "42501", missing = error.code === "P0002";
      return json({ error: denied ? "Нет отдельного права на изменение сведений воинского учёта." : missing ? "Сотрудник не найден." : "Не удалось сохранить сведения воинского учёта." }, denied ? 403 : missing ? 404 : 400);
    }
    return json(data ?? { success: false, error: "Empty response" });
  }

  if (action === "military_check_update") {
    const employmentId = String(body.employment_id ?? "");
    if (!uuid.test(employmentId)) return json({ error: "Valid employment_id is required" }, 400);
    const militaryData = body.military_data;
    if (!militaryData || typeof militaryData !== "object" || Array.isArray(militaryData)) return json({ error: "military_data must be an object" }, 400);
    const { data, error } = await admin.rpc("nexus_hr_save_employment_military_check", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId,
      p_employment_id: employmentId, p_data: militaryData,
      p_reason: body.reason == null ? null : String(body.reason)
    });
    if (error) {
      const denied = error.code === "42501", missing = error.code === "P0002";
      return json({ error: denied ? "Нет отдельного права на изменение сведений воинского учёта." : missing ? "Трудоустройство не найдено." : "Не удалось сохранить проверку документа." }, denied ? 403 : missing ? 404 : 400);
    }
    return json(data ?? { success: false, error: "Empty response" });
  }


  if (action === "military_get") {
    const [profileResult, documentsResult] = await Promise.all([
      admin.rpc("nexus_hr_get_employee_military_data", {
        p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId
      }),
      admin.rpc("nexus_hr_get_employee_military_documents", {
        p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId
      })
    ]);
    const error = profileResult.error || documentsResult.error;
    if (error) {
      const denied = error.code === "42501";
      return json({ error: denied ? "Нет прав на просмотр сведений воинского учёта." : "Не удалось загрузить сведения воинского учёта." }, denied ? 403 : 400);
    }
    const documents = [];
    for (const doc of documentsResult.data?.documents || []) {
      const { data: signed, error: signedError } = await admin.storage.from("hr-military-documents").createSignedUrl(doc.storage_path, 300);
      if (!signedError && signed?.signedUrl) documents.push({ ...doc, url: signed.signedUrl });
    }
    return json({ success: true, ...profileResult.data, documents });
  }

  if (action === "military_save_profile") {
    const profile = body.profile;
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) return json({ error: "Некорректные сведения воинского учёта." }, 400);
    const { data, error } = await admin.rpc("nexus_hr_save_employee_military_profile", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId,
      p_data: profile, p_reason: cleanText(body.reason, 500) || null
    });
    if (error) {
      const denied = error.code === "42501";
      return json({ error: denied ? "Нет прав на изменение сведений воинского учёта." : "Не удалось сохранить сведения воинского учёта." }, denied ? 403 : 400);
    }
    return json(data ?? { success: true });
  }

  if (action === "military_save_check") {
    const employmentId = String(body.employment_id ?? "");
    if (!uuid.test(employmentId)) return json({ error: "Выберите трудоустройство." }, 400);
    const check = body.check;
    if (!check || typeof check !== "object" || Array.isArray(check)) return json({ error: "Некорректные данные проверки." }, 400);
    const { data, error } = await admin.rpc("nexus_hr_save_employment_military_check", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId,
      p_employment_id: employmentId, p_data: check, p_reason: cleanText(body.reason, 500) || null
    });
    if (error) {
      const denied = error.code === "42501";
      return json({ error: denied ? "Нет прав на изменение проверки." : "Не удалось сохранить проверку документа." }, denied ? 403 : 400);
    }
    return json(data ?? { success: true });
  }

  if (action === "military_upload_document") {
    const mime = cleanText(body.mime_type, 80);
    const fileName = cleanText(body.file_name, 255) || "military-document";
    const documentKind = cleanText(body.document_kind, 30) || "e_vod";
    const documentForm = cleanText(body.document_form, 20);
    const employmentId = cleanText(body.employment_id, 64) || null;
    const generatedRaw = cleanText(body.document_generated_at, 80);
    const generatedAt = generatedRaw ? new Date(generatedRaw) : null;
    if (!["application/pdf","image/jpeg","image/png"].includes(mime) || !["e_vod","paper_vod","other"].includes(documentKind) || !["electronic","paper"].includes(documentForm)) {
      return json({ error: "Проверьте тип и формат документа." }, 400);
    }
    if (employmentId && !uuid.test(employmentId)) return json({ error: "Некорректное трудоустройство." }, 400);
    if (generatedRaw && (!generatedAt || Number.isNaN(generatedAt.getTime()))) return json({ error: "Некорректная дата формирования документа." }, 400);
    if (typeof body.data_base64 !== "string") return json({ error: "Файл не получен." }, 400);
    let bytes: Uint8Array;
    try { bytes = decodeBase64(body.data_base64); } catch { return json({ error: "Файл повреждён." }, 400); }
    if (!bytes.length || bytes.length > 2 * 1024 * 1024 || !validFileSignature(bytes, mime)) return json({ error: "Файл не соответствует заявленному формату или превышает 2 МБ." }, 400);
    const ext = mime === "application/pdf" ? "pdf" : mime === "image/jpeg" ? "jpg" : "png";
    const path = `${tenantId}/${employeeId}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await admin.storage.from("hr-military-documents").upload(path, new Blob([bytes], { type: mime }), { contentType: mime, upsert: false });
    if (uploadError) return json({ error: "Не удалось сохранить файл в защищённом хранилище." }, 500);
    const { data, error } = await admin.rpc("nexus_hr_add_employee_military_document", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employee_id: employeeId,
      p_employment_id: employmentId, p_document_kind: documentKind, p_document_form: documentForm,
      p_file_name: fileName, p_mime_type: mime, p_size_bytes: bytes.length, p_storage_path: path,
      p_document_generated_at: generatedAt ? generatedAt.toISOString() : null
    });
    if (error || !data?.success) {
      await admin.storage.from("hr-military-documents").remove([path]);
      const denied = error?.code === "42501";
      return json({ error: denied ? "Нет прав на загрузку документа." : "Не удалось зарегистрировать документ." }, denied ? 403 : 400);
    }
    return json({ success: true, document_id: data.document_id });
  }

  return json({ error: "Unsupported action" }, 400);
});
