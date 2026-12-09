create or replace function public.nexus_complete_username_first_login(p_user_id uuid)
returns boolean language sql security definer set search_path=pg_catalog,core
as $function$
  with updated as (
    update core.user_login_aliases set must_change_password=false,updated_at=now()
    where user_id=p_user_id and status='active' returning user_id
  ) select exists(select 1 from updated);
$function$;
revoke all on function public.nexus_complete_username_first_login(uuid) from public,anon,authenticated;
grant execute on function public.nexus_complete_username_first_login(uuid) to service_role;
