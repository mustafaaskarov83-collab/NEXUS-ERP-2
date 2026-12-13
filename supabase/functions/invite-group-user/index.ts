import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const INVITE_REDIRECT_URL = "https://mustafaaskarov83-collab.github.io/NEXUS-ERP-2/";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
  const actorId = authData.user.id;

  let body: { email?: string; tenant_id?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const tenantId = String(body.tenant_id ?? "");
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "A valid email is required" }, 400);
  if (!uuidPattern.test(tenantId)) return json({ error: "A valid tenant_id is required" }, 400);

  const { data: allowed, error: permissionError } = await admin.rpc(
    "nexus_can_invite_group_user",
    { p_tenant_id: tenantId, p_actor_user_id: actorId },
  );
  if (permissionError) return json({ error: "Unable to verify permissions" }, 500);
  if (allowed !== true) return json({ error: "Insufficient permissions" }, 403);

  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
    email,
    { redirectTo: INVITE_REDIRECT_URL },
  );
  if (inviteError || !invited.user) {
    return json({ error: inviteError?.message ?? "Invitation failed" }, 400);
  }

  const { data: membershipId, error: membershipError } = await admin.rpc(
    "nexus_register_invited_tenant_member",
    { p_tenant_id: tenantId, p_user_id: invited.user.id },
  );

  if (membershipError) {
    await admin.auth.admin.deleteUser(invited.user.id);
    return json({ error: "Invitation could not be registered; the pending Auth user was rolled back" }, 500);
  }

  return json({
    success: true,
    invited_user_id: invited.user.id,
    tenant_membership_id: membershipId,
    status: "invited",
  }, 201);
});