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
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

  let body: { tenant_id?: string; company_id?: string; user_id?: string; role_code?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }

  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const tenantId = String(body.tenant_id ?? "");
  const companyId = String(body.company_id ?? "");
  const userId = String(body.user_id ?? "");
  const roleCode = String(body.role_code ?? "").trim();

  if (![tenantId, companyId, userId].every(value => uuid.test(value)) ||
      !/^[a-z][a-z0-9_]{1,63}$/.test(roleCode)) {
    return json({ error: "Проверьте компанию, пользователя и выбранную роль." }, 400);
  }

  const { data, error } = await admin.rpc("nexus_add_company_access", {
    p_tenant_id: tenantId,
    p_company_id: companyId,
    p_user_id: userId,
    p_role_code: roleCode,
    p_actor_user_id: authData.user.id,
  });

  if (error) {
    const denied = error.code === "42501";
    const missing = error.code === "22023";
    const conflict = error.code === "23514" || error.code === "23505";
    const message = denied
      ? "Недостаточно прав для управления доступом в выбранной компании."
      : missing
        ? "Пользователь или компания не имеют действующего членства в группе."
        : conflict
          ? "Доступ уже существует в конфликтующем состоянии. Требуется проверка администратором."
          : "Не удалось назначить компанию и роль. Изменения отменены.";
    return json({ error: message, error_code: error.code ?? "DATABASE_ERROR" }, denied ? 403 : conflict ? 409 : 400);
  }

  return json({ success: true, ...data }, 200);
});
