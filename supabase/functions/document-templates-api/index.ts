import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const docxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const errorStatus = (code?: string) =>
  code === "42501" ? 403 : code === "P0002" ? 404 : code === "55000" ? 409 : 400;

function inspectDocxZip(bytes: Uint8Array): { valid: boolean; reason?: string } {
  if (bytes.length < 22) return { valid: false, reason: "Файл слишком мал для ZIP-контейнера." };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const min = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= min; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return { valid: false, reason: "Не найден завершающий каталог ZIP." };
  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const diskEntries = view.getUint16(eocd + 8, true);
  const entries = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== entries) {
    return { valid: false, reason: "Многотомные ZIP-архивы не поддерживаются." };
  }
  if (entries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    return { valid: false, reason: "ZIP64 DOCX пока не поддерживается; пересохраните документ в обычном формате DOCX." };
  }
  if (!entries || centralOffset + centralSize > eocd || centralOffset >= bytes.length) {
    return { valid: false, reason: "Центральный каталог ZIP повреждён или пуст." };
  }
  const names = new Set<string>();
  let offset = centralOffset;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) {
      return { valid: false, reason: "Повреждена запись центрального каталога ZIP." };
    }
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const end = offset + 46 + nameLength + extraLength + commentLength;
    if (end > bytes.length) return { valid: false, reason: "Обрезана запись ZIP." };
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength)).replace(/\\/g, "/");
    names.add(name);
    offset = end;
  }
  if (!names.has("[Content_Types].xml")) return { valid: false, reason: "В DOCX отсутствует [Content_Types].xml." };
  if (!names.has("word/document.xml")) return { valid: false, reason: "В DOCX отсутствует word/document.xml." };
  if (offset !== centralOffset + centralSize) return { valid: false, reason: "Размер центрального каталога ZIP не совпадает с его записями." };
  return { valid: true };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const length = Number(req.headers.get("content-length") || 0);
  if (length > 256 * 1024) return json({ error: "Запрос слишком большой." }, 413);

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Требуется авторизация." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Серверная конфигурация недоступна." }, 500);

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Недействительная сессия." }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Некорректный JSON-запрос." }, 400);
  }

  const tenantId = String(body.tenant_id ?? "");
  if (!uuid.test(tenantId)) return json({ error: "Не указана корректная группа компаний." }, 400);
  const action = String(body.action ?? "");
  const templateId = String(body.template_id ?? "");
  const versionId = String(body.version_id ?? "");
  const validTemplate = uuid.test(templateId);
  const validVersion = uuid.test(versionId);

  const call = async (rpcName: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(rpcName, args);
    if (error) return json({
      error: error.message || "Не удалось выполнить операцию с шаблоном.",
      error_code: error.code ?? "DATABASE_ERROR"
    }, errorStatus(error.code));
    return json(data ?? { success: true });
  };

  if (action === "list") {
    return await call("nexus_document_templates_list", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id
    });
  }

  if (action === "get") {
    if (!validTemplate) return json({ error: "Не выбран шаблон." }, 400);
    return await call("nexus_document_templates_get", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_template_id: templateId
    });
  }

  if (action === "create") {
    const documentTypeId = String(body.document_type_id ?? "");
    const code = String(body.code ?? "").trim();
    const name = String(body.name ?? "").trim();
    const description = body.description == null ? null : String(body.description).trim().slice(0, 2000);
    if (!uuid.test(documentTypeId) || !/^[a-z][a-z0-9_]{1,79}$/.test(code) || !name || name.length > 200) {
      return json({ error: "Проверьте тип, код и название шаблона." }, 400);
    }
    return await call("nexus_document_templates_create", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_document_type_id: documentTypeId, p_code: code,
      p_name: name, p_description: description
    });
  }

  if (action === "update") {
    if (!validTemplate) return json({ error: "Не выбран шаблон." }, 400);
    const code = String(body.code ?? "").trim();
    const name = String(body.name ?? "").trim();
    const description = body.description == null ? null : String(body.description).trim().slice(0, 2000);
    if (!/^[a-z][a-z0-9_]{1,79}$/.test(code) || !name || name.length > 200) {
      return json({ error: "Проверьте код и название шаблона." }, 400);
    }
    return await call("nexus_document_templates_update", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_template_id: templateId, p_code: code, p_name: name, p_description: description
    });
  }

  if (action === "prepare_upload") {
    if (!validTemplate) return json({ error: "Не выбран шаблон." }, 400);
    const fileName = String(body.file_name ?? "").trim();
    const mimeType = String(body.mime_type ?? "").trim().toLowerCase();
    const sizeBytes = Number(body.size_bytes);
    const changeNote = body.change_note == null ? null : String(body.change_note).trim().slice(0, 500);
    if (!fileName || fileName.length > 255 || /[\\/\\\\]/.test(fileName) ||
        !/\.docx$/i.test(fileName) || mimeType !== docxMime ||
        !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 20 * 1024 * 1024) {
      return json({ error: "Выберите файл DOCX размером до 20 МБ." }, 400);
    }
    const { data: prepared, error: prepareError } = await admin.rpc("nexus_document_templates_prepare_upload", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_template_id: templateId, p_file_name: fileName, p_mime_type: mimeType,
      p_size_bytes: sizeBytes, p_change_note: changeNote
    });
    if (prepareError) return json({ error: prepareError.message, error_code: prepareError.code }, errorStatus(prepareError.code));
    const { data: signed, error: signedError } = await admin.storage
      .from("nexus-documents").createSignedUploadUrl(String(prepared.storage_path), { upsert: false });
    if (signedError || !signed?.token) {
      return json({ error: signedError?.message || "Не удалось подготовить безопасную загрузку." }, 500);
    }
    return json({
      success: true, bucket: "nexus-documents", path: prepared.storage_path,
      token: signed.token, version_id: prepared.version_id,
      version_number: prepared.version_number
    });
  }

  if (action === "finalize_upload") {
    if (!validTemplate || !validVersion) return json({ error: "Не выбран шаблон или версия." }, 400);
    const path = String(body.storage_path ?? "");
    const expectedPrefix = tenantId + "/templates/" + templateId + "/" + versionId + "-";
    if (!path.startsWith(expectedPrefix) || path.length > 700) {
      return json({ error: "Некорректный путь загруженного файла." }, 400);
    }
    const { data: info, error: infoError } = await admin.storage.from("nexus-documents").info(path);
    if (infoError || !info) return json({ error: "Файл не найден в закрытом хранилище." }, 400);
    const metadata = info.metadata ?? {};
    const storedMime = String(info.contentType ?? info.mimetype ?? metadata.mimetype ?? "").toLowerCase();
    const { data: file, error: downloadError } = await admin.storage.from("nexus-documents").download(path);
    if (downloadError || !file) return json({ error: "Не удалось прочитать загруженный файл из хранилища.", technical_reason: downloadError?.message ?? null }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const actualSize = bytes.byteLength;
    if (actualSize < 1 || actualSize > 20 * 1024 * 1024) {
      await admin.storage.from("nexus-documents").remove([path]);
      return json({ error: "Фактический размер файла вне допустимого диапазона 1 байт — 20 МБ. Файл удалён.", technical_reason: "actual_bytes=" + actualSize }, 400);
    }
    if (storedMime && storedMime !== docxMime) {
      await admin.storage.from("nexus-documents").remove([path]);
      return json({ error: "Хранилище определило неподдерживаемый MIME-тип. Файл удалён.", technical_reason: "stored_mime=" + storedMime }, 400);
    }
    const docxCheck = inspectDocxZip(bytes);
    if (!docxCheck.valid) {
      await admin.storage.from("nexus-documents").remove([path]);
      return json({ error: "Файл не является корректным DOCX. Файл удалён.", technical_reason: docxCheck.reason }, 400);
    }
    const actualMime = docxMime;
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const checksum = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const { data, error } = await admin.rpc("nexus_document_templates_finalize_upload", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_template_id: templateId, p_version_id: versionId,
      p_mime_type: actualMime, p_size_bytes: actualSize,
      p_storage_path: path, p_checksum_sha256: checksum
    });
    if (error) {
      await admin.storage.from("nexus-documents").remove([path]);
      return json({ error: error.message, error_code: error.code }, errorStatus(error.code));
    }
    return json(data ?? { success: true });
  }

  if (action === "save_fields") {
    if (!validTemplate || !validVersion || !Array.isArray(body.fields)) {
      return json({ error: "Проверьте шаблон, версию и список переменных." }, 400);
    }
    if (body.fields.length > 100) return json({ error: "Допускается не более 100 переменных." }, 400);
    return await call("nexus_document_templates_save_fields", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_template_id: templateId, p_version_id: versionId, p_fields: body.fields
    });
  }

  if (action === "activate") {
    if (!validTemplate || !validVersion) return json({ error: "Не выбран шаблон или версия." }, 400);
    return await call("nexus_document_templates_activate", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_template_id: templateId, p_version_id: versionId
    });
  }

  if (action === "archive") {
    if (!validTemplate) return json({ error: "Не выбран шаблон." }, 400);
    return await call("nexus_document_templates_archive", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_template_id: templateId
    });
  }

  if (action === "download") {
    if (!validTemplate || !validVersion) return json({ error: "Не выбран шаблон или версия." }, 400);
    const { data: access, error: accessError } = await admin.rpc("nexus_document_templates_file_access", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_template_id: templateId, p_version_id: versionId
    });
    if (accessError) return json({ error: accessError.message, error_code: accessError.code }, errorStatus(accessError.code));
    const { data: signed, error: signedError } = await admin.storage
      .from(String(access.storage_bucket)).createSignedUrl(String(access.storage_path), 60, {
        download: String(access.file_name)
      });
    if (signedError || !signed?.signedUrl) return json({ error: signedError?.message || "Не удалось подготовить скачивание." }, 500);
    return json({ success: true, signed_url: signed.signedUrl, file_name: access.file_name });
  }

  return json({ error: "Неизвестная операция библиотеки шаблонов." }, 400);
});
