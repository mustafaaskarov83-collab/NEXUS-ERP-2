create or replace function public.nexus_get_user_login_aliases(p_tenant_id uuid,p_user_ids uuid[])
returns jsonb language sql stable security definer set search_path=pg_catalog,core
as $function$
  select coalesce(jsonb_object_agg(ula.user_id::text,jsonb_build_object('login_name',ula.login_name,'status',ula.status,'must_change_password',ula.must_change_password)),'{}'::jsonb)
  from core.user_login_aliases ula where ula.tenant_id=p_tenant_id and ula.user_id=any(coalesce(p_user_ids,array[]::uuid[]));
$function$;
revoke all on function public.nexus_get_user_login_aliases(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.nexus_get_user_login_aliases(uuid,uuid[]) to service_role;
