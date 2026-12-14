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
