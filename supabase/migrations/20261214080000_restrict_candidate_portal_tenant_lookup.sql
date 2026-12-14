-- Candidate portal tenant lookup is internal to the Edge Function.
-- The Edge Function calls this with service_role; browser clients do not need RPC access.
revoke all on function public.nexus_candidate_portal_tenant_id() from public, anon, authenticated;
grant execute on function public.nexus_candidate_portal_tenant_id() to service_role;
