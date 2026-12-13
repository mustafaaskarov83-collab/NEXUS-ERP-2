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

  const authHeader = req.headers.get("Authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

  let body: { tenant_id?: string; company_id?: string; user_id?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }

  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const tenantId = String(body.tenant_id ?? "");
  const companyId = String(body.company_id ?? "");
  const userId = String(body.user_id ?? "");
  if (![tenantId, companyId, userId].every((value) => uuidPattern.test(value))) {
    return json({ error: "Valid tenant_id, company_id and user_id are required" }, 400);
  }

  const { data: membershipId, error } = await admin.rpc("nexus_add_company_member", {
    p_tenant_id: tenantId, p_company_id: companyId, p_user_id: userId, p_actor_user_id: authData.user.id,
  });
  if (error) {
    const denied = error.code === "42501";
    return json({ error: denied ? "Insufficient permissions" : "Company membership could not be created" }, denied ? 403 : 400);
  }
  return json({ success: true, company_membership_id: membershipId, status: "active" }, 200);
});