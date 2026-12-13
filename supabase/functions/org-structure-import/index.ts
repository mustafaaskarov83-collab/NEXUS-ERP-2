import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ success: false, error: "Требуется авторизация. Войдите в систему заново." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ success: false, error: "Сервер импорта не настроен." }, 500);
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ success: false, error: "Сессия истекла. Войдите в систему заново." }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ success: false, error: "Не удалось прочитать запрос." }, 400); }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const tenantId = String(body.tenant_id ?? "");
  if (!uuid.test(tenantId)) return json({ success: false, error: "Не удалось определить группу компаний." }, 400);

  if (body.action === "list") {
    const { data, error } = await admin.rpc("nexus_hr_list_org_structure_data", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id
    });
    if (error) return json({ success: false, error: error.message || "Не удалось загрузить данные оргструктуры." }, error.code === "42501" ? 403 : 400);
    return json(data ?? { success: false, error: "Пустой ответ сервера." });
  }

  if (body.action === "staffing_summary") {
    const companyId = String(body.company_id ?? "");
    if (companyId && !uuid.test(companyId)) return json({ success: false, error: "Некорректная компания." }, 400);
    const { data, error } = await admin.rpc("nexus_hr_get_org_staffing_summary", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_company_id: companyId || null
    });
    if (error) return json({ success: false, error: error.message || "Не удалось загрузить штатные показатели." }, error.code === "42501" ? 403 : 400);
    return json(data ?? { success: false, error: "Пустой ответ сервера." });
  }

  if (body.action === "staffing_norm_set") {
    const companyId = String(body.company_id ?? "");
    const dimension = String(body.dimension ?? "");
    const value = String(body.value ?? "");
    const approvedUnits = Number(body.approved_units);
    if (!uuid.test(companyId)) return json({ success: false, error: "Выберите компанию." }, 400);
    if (!Number.isFinite(approvedUnits) || approvedUnits < 0 || approvedUnits > 100000 || Math.round(approvedUnits * 100) !== approvedUnits * 100) {
      return json({ success: false, error: "Норма должна быть числом от 0 до 100000 с точностью до двух знаков." }, 400);
    }
    const { data, error } = await admin.rpc("nexus_hr_set_org_staffing_norm", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_company_id: companyId,
      p_dimension: dimension, p_value: value, p_approved_units: approvedUnits
    });
    if (error) return json({ success: false, error: error.message || "Не удалось сохранить норму." }, error.code === "42501" ? 403 : 400);
    return json(data ?? { success: false, error: "Пустой ответ сервера." });
  }

  if (body.action === "manage") {
    const field = String(body.field ?? "");
    const operation = String(body.operation ?? "");
    const oldValue = body.old_value == null ? null : String(body.old_value);
    const newValue = body.new_value == null ? "" : String(body.new_value);
    if (!["department", "position", "region", "city", "department_code", "project"].includes(field)) return json({ success: false, error: "Неизвестная вкладка оргструктуры." }, 400);
    if (!["add", "rename"].includes(operation)) return json({ success: false, error: "Неизвестное действие." }, 400);
    if (!newValue.trim() || newValue.length > 250) return json({ success: false, error: "Введите значение длиной до 250 символов." }, 400);
    const { data, error } = await admin.rpc("nexus_hr_manage_org_structure_value", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
      p_field: field, p_operation: operation, p_old_value: oldValue, p_new_value: newValue
    });
    if (error) return json({ success: false, error: error.message || "Не удалось сохранить значение." }, error.code === "42501" ? 403 : 400);
    return json(data ?? { success: false, error: "Сервер не вернул результат сохранения." });
  }

  const rows = body.rows;
  const fields = ["department", "position", "region", "city", "department_code", "project"];
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 10000) return json({ success: false, error: "В Excel должны быть строки с данными (не более 10000)." }, 400);
  for (const row of rows) {
    if (!row || typeof row !== "object" || fields.some((field) => row[field] !== undefined && typeof row[field] !== "string")) {
      return json({ success: false, error: "Структура Excel не распознана. Проверьте шесть колонок." }, 400);
    }
  }
  const { data, error } = await admin.rpc("nexus_hr_import_org_structure_data", {
    p_tenant_id: tenantId, p_actor_user_id: authData.user.id,
    p_file_name: String(body.file_name ?? "org-structure.xlsx"), p_rows: rows
  });
  if (error) return json({ success: false, error: error.message || "Не удалось загрузить файл оргструктуры." }, error.code === "42501" ? 403 : 400);
  return json(data ?? { success: false, error: "Сервер не вернул результат импорта." });
});