create or replace function public.nexus_get_my_login_security_state(p_user_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,core
as $function$
  select coalesce((select ula.must_change_password from core.user_login_aliases ula where ula.user_id=p_user_id and ula.status='active' limit 1),false);
$function$;
revoke all on function public.nexus_get_my_login_security_state(uuid) from public,anon,authenticated;
grant execute on function public.nexus_get_my_login_security_state(uuid) to service_role;
