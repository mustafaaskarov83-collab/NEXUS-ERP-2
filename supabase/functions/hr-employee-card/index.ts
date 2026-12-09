import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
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
    const { data, error } = await admin.rpc("nexus_hr_update_employment", {
      p_tenant_id: tenantId, p_actor_user_id: authData.user.id, p_employment_id: employmentId,
      p_employment_data: employmentData,
      p_effective_date: body.effective_date ? String(body.effective_date) : null,
      p_reason: body.reason == null ? null : String(body.reason)
    });
    if (error) {
      const denied = error.code === "42501", missing = error.code === "P0002";
      return json({ error: denied ? "Недостаточно прав для изменения трудоустройства." : missing ? "Трудоустройство не найдено." : "Не удалось сохранить трудоустройство. Проверьте даты, оклад и подразделение." }, denied ? 403 : missing ? 404 : 400);
    }
    return json(data ?? { success: false, error: "Empty response" });
  }
  return json({ error: "Unsupported action" }, 400);
});
