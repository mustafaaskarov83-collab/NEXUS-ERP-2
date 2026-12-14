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
const validDate = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
  const date = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : undefined;
};
const optionalUuid = (value: unknown): string | null | undefined => {
  if (value === undefined || value === null || value === "") return null;
  const text = String(value);
  return uuid.test(text) ? text : undefined;
};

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

  const companyId = optionalUuid(body.company_id);
  const employeeId = optionalUuid(body.employee_id);
  const employmentId = optionalUuid(body.employment_id);
  if (companyId === undefined || employeeId === undefined || employmentId === undefined) {
    return json({ error: "Проверьте идентификаторы компании, сотрудника и трудоустройства." }, 400);
  }

  const action = String(body.action ?? "");

  if (["prepare_upload","finalize_upload","download"].includes(action)) {
    const documentId = String(body.document_id ?? "");
    if (!uuid.test(documentId)) return json({ error: "Не выбран документ." }, 400);

    if (action === "prepare_upload") {
      const fileName = String(body.file_name ?? "").trim();
      const mimeType = String(body.mime_type ?? "").trim().toLowerCase();
      const sizeBytes = Number(body.size_bytes);
      const allowed = new Set([
        "application/pdf","image/jpeg","image/png","application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation"
      ]);
      if (!fileName || fileName.length > 255 || /[\\/\\\\]/.test(fileName) ||
          !allowed.has(mimeType) || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 20 * 1024 * 1024) {
        return json({ error: "Файл должен быть PDF, изображением или документом Office размером до 20 МБ." }, 400);
      }
      const { data: access, error: accessError } = await admin.rpc("nexus_documents_file_access", {
        p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
        p_document_id: documentId, p_action: "upload", p_version_id: null
      });
      if (accessError) return json({ error: accessError.message, error_code: accessError.code }, accessError.code === "42501" ? 403 : 400);
      const safeName = fileName.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-120) || "document";
      const path = `${tenantId}/${documentId}/${crypto.randomUUID()}-${safeName}`;
      const { data: signed, error: signedError } = await admin.storage.from("nexus-documents").createSignedUploadUrl(path, { upsert: false });
      if (signedError || !signed?.token) return json({ error: signedError?.message || "Не удалось подготовить безопасную загрузку." }, 500);
      return json({ success: true, bucket: "nexus-documents", path, token: signed.token });
    }

    if (action === "finalize_upload") {
      const path = String(body.storage_path ?? "");
      const expectedPrefix = `${tenantId}/${documentId}/`;
      if (!path.startsWith(expectedPrefix) || path.length > 500) return json({ error: "Некорректный путь загруженного файла." }, 400);
      const { data: access, error: accessError } = await admin.rpc("nexus_documents_file_access", {
        p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
        p_document_id: documentId, p_action: "upload", p_version_id: null
      });
      if (accessError) return json({ error: accessError.message, error_code: accessError.code }, accessError.code === "42501" ? 403 : 400);
      const { data: info, error: infoError } = await admin.storage.from("nexus-documents").info(path);
      if (infoError || !info) return json({ error: "Файл не найден в защищённом хранилище." }, 400);
      const metadata = info.metadata ?? {};
      const actualSize = Number(metadata.size ?? info.size ?? 0);
      const actualMime = String(info.contentType ?? info.mimetype ?? metadata.mimetype ?? body.mime_type ?? "").toLowerCase();
      const allowed = new Set([
        "application/pdf","image/jpeg","image/png","application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation"
      ]);
      if (!Number.isInteger(actualSize) || actualSize < 1 || actualSize > 20 * 1024 * 1024 || !allowed.has(actualMime)) {
        await admin.storage.from("nexus-documents").remove([path]);
        return json({ error: "Фактический размер или формат файла не разрешён. Файл удалён." }, 400);
      }
      const fileName = String(body.file_name ?? "").trim().slice(0,255);
      const { data: registered, error: registerError } = await admin.rpc("nexus_documents_register_version", {
        p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
        p_document_id: documentId, p_file_name: fileName,
        p_mime_type: actualMime, p_size_bytes: actualSize,
        p_storage_path: path,
        p_change_note: body.change_note == null ? null : String(body.change_note).trim().slice(0,500)
      });
      if (registerError) {
        await admin.storage.from("nexus-documents").remove([path]);
        return json({ error: registerError.message, error_code: registerError.code }, registerError.code === "42501" ? 403 : 400);
      }
      return json(registered ?? { success: true });
    }

    const versionId = String(body.version_id ?? "");
    if (!uuid.test(versionId)) return json({ error: "Не выбрана версия файла." }, 400);
    const { data: fileAccess, error: fileAccessError } = await admin.rpc("nexus_documents_file_access", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_document_id: documentId, p_action: "download", p_version_id: versionId
    });
    if (fileAccessError) return json({ error: fileAccessError.message, error_code: fileAccessError.code }, fileAccessError.code === "42501" ? 403 : 404);
    const { data: signedDownload, error: downloadError } = await admin.storage
      .from(String(fileAccess.storage_bucket)).createSignedUrl(String(fileAccess.storage_path), 60, { download: String(fileAccess.file_name) });
    if (downloadError || !signedDownload?.signedUrl) return json({ error: downloadError?.message || "Не удалось подготовить скачивание." }, 500);
    return json({ success: true, signed_url: signedDownload.signedUrl, file_name: fileAccess.file_name });
  }
  let rpcName: string;
  let rpcArgs: Record<string, unknown>;

  switch (action) {
    case "list_types":
      rpcName = "nexus_documents_list_types";
      rpcArgs = {
        p_tenant_id: tenantId,
        p_actor_user_id: authData.user.id,
        p_company_id: companyId
      };
      break;

    case "list": {
      const limit = body.limit === undefined ? 50 : Number(body.limit);
      const offset = body.offset === undefined ? 0 : Number(body.offset);
      const search = body.search == null ? null : String(body.search).trim().slice(0, 120);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 ||
          !Number.isInteger(offset) || offset < 0) {
        return json({ error: "Некорректные параметры списка документов." }, 400);
      }
      rpcName = "nexus_documents_list";
      rpcArgs = {
        p_tenant_id: tenantId,
        p_actor_user_id: authData.user.id,
        p_company_id: companyId,
        p_employee_id: employeeId,
        p_search: search,
        p_limit: limit,
        p_offset: offset
      };
      break;
    }

    case "get": {
      const documentId = String(body.document_id ?? "");
      if (!uuid.test(documentId)) return json({ error: "Не выбран документ." }, 400);
      rpcName = "nexus_documents_get";
      rpcArgs = {
        p_tenant_id: tenantId,
        p_actor_user_id: authData.user.id,
        p_document_id: documentId
      };
      break;
    }

    case "create": {
      const typeCode = String(body.type_code ?? "").trim();
      const title = String(body.title ?? "").trim().slice(0, 500);
      if (!/^[a-z][a-z0-9_]{1,79}$/.test(typeCode) || !title) {
        return json({ error: "Укажите тип и название документа." }, 400);
      }
      const issueDate = validDate(body.issue_date);
      const effectiveDate = validDate(body.effective_date);
      const expiryDate = validDate(body.expiry_date);
      if (issueDate === undefined || effectiveDate === undefined || expiryDate === undefined) {
        return json({ error: "Проверьте даты документа. Используйте формат ГГГГ-ММ-ДД." }, 400);
      }
      const metadata = body.metadata ?? {};
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
        return json({ error: "Дополнительные данные должны быть объектом." }, 400);
      }
      rpcName = "nexus_documents_create";
      rpcArgs = {
        p_tenant_id: tenantId,
        p_actor_user_id: authData.user.id,
        p_company_id: companyId,
        p_type_code: typeCode,
        p_title: title,
        p_employee_id: employeeId,
        p_employment_id: employmentId,
        p_document_number: body.document_number == null ? null : String(body.document_number).trim().slice(0, 120),
        p_issue_date: issueDate,
        p_effective_date: effectiveDate,
        p_expiry_date: expiryDate,
        p_metadata: metadata
      };
      break;
    }

    case "update": {
      const documentId = String(body.document_id ?? "");
      const title = String(body.title ?? "").trim().slice(0, 500);
      const issueDate = validDate(body.issue_date);
      const effectiveDate = validDate(body.effective_date);
      const expiryDate = validDate(body.expiry_date);
      const metadata = body.metadata ?? {};
      if (!uuid.test(documentId) || !title) return json({ error: "Не указан документ или его название." }, 400);
      if (issueDate === undefined || effectiveDate === undefined || expiryDate === undefined) {
        return json({ error: "Проверьте даты документа. Используйте формат ГГГГ-ММ-ДД." }, 400);
      }
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
        return json({ error: "Дополнительные данные должны быть объектом." }, 400);
      }
      rpcName = "nexus_documents_update";
      rpcArgs = {
        p_tenant_id: tenantId,
        p_actor_user_id: authData.user.id,
        p_document_id: documentId,
        p_title: title,
        p_document_number: body.document_number == null ? null : String(body.document_number).trim().slice(0, 120),
        p_issue_date: issueDate,
        p_effective_date: effectiveDate,
        p_expiry_date: expiryDate,
        p_metadata: metadata
      };
      break;
    }

    default:
      return json({ error: "Неизвестная операция DOCUMENTS." }, 400);
  }

  const { data, error } = await admin.rpc(rpcName, rpcArgs);
  if (error) {
    const denied = error.code === "42501";
    const missing = error.code === "P0002";
    const conflict = error.code === "55000";
    return json({
      error: error.message || "Не удалось выполнить операцию с документом.",
      error_code: error.code ?? "DATABASE_ERROR"
    }, denied ? 403 : missing ? 404 : conflict ? 409 : 400);
  }

  return json(data ?? { success: true });
});
