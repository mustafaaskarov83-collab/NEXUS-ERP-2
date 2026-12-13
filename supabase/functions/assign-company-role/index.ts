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
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

  let body: { tenant_id?: string; company_id?: string; user_id?: string; role_code?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }

  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const tenantId = String(body.tenant_id ?? "");
  const companyId = String(body.company_id ?? "");
  const userId = String(body.user_id ?? "");
  const roleCode = String(body.role_code ?? "").trim();

  if (![tenantId, companyId, userId].every((value) => uuidPattern.test(value)) ||
      !/^[a-z][a-z0-9_]{1,63}$/.test(roleCode)) {
    return json({ error: "Valid tenant_id, company_id, user_id and role_code are required" }, 400);
  }

  const { data: assignmentId, error } = await admin.rpc("nexus_assign_company_role", {
    p_tenant_id: tenantId,
    p_company_id: companyId,
    p_user_id: userId,
    p_role_code: roleCode,
    p_actor_user_id: authData.user.id,
  });

  if (error) {
    const denied = error.code === "42501";
    return json({ error: denied ? "Insufficient permissions" : "Role assignment could not be completed" }, denied ? 403 : 400);
  }

  return json({ success: true, role_assignment_id: assignmentId, role_code: roleCode }, 200);
});