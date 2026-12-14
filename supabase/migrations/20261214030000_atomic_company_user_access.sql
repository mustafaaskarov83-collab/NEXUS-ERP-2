create or replace function public.nexus_add_company_access(
  p_tenant_id uuid,
  p_company_id uuid,
  p_user_id uuid,
  p_role_code text,
  p_actor_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_company_membership_id uuid;
  v_role_assignment_id uuid;
begin
  if p_tenant_id is null or p_company_id is null or p_user_id is null
     or p_actor_user_id is null or nullif(trim(p_role_code), '') is null then
    raise exception 'Required parameters are missing' using errcode = '22004';
  end if;

  v_company_membership_id := public.nexus_add_company_member(
    p_tenant_id, p_company_id, p_user_id, p_actor_user_id
  );

  v_role_assignment_id := public.nexus_assign_company_role(
    p_tenant_id, p_company_id, p_user_id, trim(p_role_code), p_actor_user_id
  );

  return jsonb_build_object(
    'company_membership_id', v_company_membership_id,
    'role_assignment_id', v_role_assignment_id,
    'company_id', p_company_id,
    'user_id', p_user_id,
    'role_code', trim(p_role_code)
  );
end;
$function$;

revoke all on function public.nexus_add_company_access(uuid,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.nexus_add_company_access(uuid,uuid,uuid,text,uuid) to service_role;
