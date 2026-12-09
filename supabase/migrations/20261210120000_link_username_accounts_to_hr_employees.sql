
drop function if exists public.nexus_register_username_group_user(uuid,uuid,text,text,text,uuid,text,uuid);

create or replace function public.nexus_register_username_group_user(
  p_tenant_id uuid,
  p_user_id uuid,
  p_login_name text,
  p_auth_email text,
  p_display_name text,
  p_company_id uuid,
  p_employee_id uuid,
  p_role_code text,
  p_actor_user_id uuid
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, core, auth, hr, parties
as $function$
declare
  v_membership_id uuid;
  v_role_id uuid;
  v_person_id uuid;
begin
  if p_tenant_id is null or p_user_id is null or p_actor_user_id is null
     or p_company_id is null or p_employee_id is null
     or p_login_name is null or p_auth_email is null then
    raise exception 'Required account and employee fields are missing' using errcode = '22023';
  end if;

  if p_login_name <> lower(p_login_name)
     or p_login_name !~ '^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$'
     or position('..' in p_login_name) > 0
     or p_auth_email <> p_login_name || '@accounts.nexus.invalid' then
    raise exception 'Invalid login alias' using errcode = '22023';
  end if;
  if p_role_code not in ('employee','company_admin') then
    raise exception 'Unsupported company role' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from core.tenant_memberships tm
    join core.role_assignments ra on ra.tenant_id=tm.tenant_id and ra.tenant_membership_id=tm.id
      and ra.scope_type='tenant' and ra.company_id is null and ra.organizational_unit_id is null
      and ra.status='active' and ra.valid_from<=now() and (ra.valid_until is null or ra.valid_until>now())
    join core.roles r on r.id=ra.role_id and r.tenant_id=ra.tenant_id and r.status='active'
    join core.role_permissions rp on rp.tenant_id=r.tenant_id and rp.role_id=r.id
    join core.permissions p on p.id=rp.permission_id and p.code='core.users.manage' and p.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id and tm.status='active'
      and (tm.ended_at is null or tm.ended_at>now())
  ) then raise exception 'Group-level user management permission required' using errcode = '42501'; end if;

  if exists (
    select 1 from core.access_revocations ar
    where ar.tenant_id=p_tenant_id and ar.user_id=p_actor_user_id
      and ar.scope_type='tenant' and ar.status='active'
      and (ar.expires_at is null or ar.expires_at>now())
  ) then raise exception 'Actor access is revoked' using errcode = '42501'; end if;

  if not exists (
    select 1 from core.companies c
    where c.id=p_company_id and c.tenant_id=p_tenant_id and c.status='active'
  ) then raise exception 'Active company in this group is required' using errcode = '22023'; end if;

  select e.person_party_id into v_person_id
  from hr.employees e
  where e.id=p_employee_id and e.tenant_id=p_tenant_id and e.status='active'
    and exists (
      select 1 from hr.employments em
      where em.tenant_id=e.tenant_id and em.employee_id=e.id
        and em.company_id=p_company_id and em.status='active'
    );

  if v_person_id is null then
    raise exception 'Select an active employee of the selected company' using errcode = '22023';
  end if;

  if exists (
    select 1 from core.user_person_links upl
    where upl.tenant_id=p_tenant_id and upl.person_id=v_person_id and upl.status='active'
  ) then raise exception 'This employee already has an active user account' using errcode = '23505'; end if;

  select r.id into v_role_id
  from core.roles r
  where r.tenant_id=p_tenant_id and r.code=p_role_code
    and r.scope_type='company' and r.status='active';
  if v_role_id is null then raise exception 'Requested company role is unavailable' using errcode = '22023'; end if;

  if not exists (select 1 from auth.users where id=p_user_id)
     or not exists (select 1 from core.user_profiles where user_id=p_user_id) then
    raise exception 'Auth user profile is missing' using errcode = '23503';
  end if;

  insert into core.tenant_memberships (tenant_id,user_id,status,joined_at)
  values (p_tenant_id,p_user_id,'active',now()) returning id into v_membership_id;

  insert into core.company_memberships (tenant_id,company_id,tenant_membership_id,user_id,status,joined_at)
  values (p_tenant_id,p_company_id,v_membership_id,p_user_id,'active',now());

  insert into core.role_assignments (tenant_id,role_id,tenant_membership_id,scope_type,company_id,organizational_unit_id,status,valid_from,assigned_by_user_id)
  values (p_tenant_id,v_role_id,v_membership_id,'company',p_company_id,null,'active',now(),p_actor_user_id);

  insert into core.user_login_aliases (tenant_id,user_id,login_name,auth_email,status,must_change_password,created_by_user_id)
  values (p_tenant_id,p_user_id,p_login_name,p_auth_email,'active',true,p_actor_user_id);

  insert into core.user_person_links (tenant_id,user_id,person_id,status)
  values (p_tenant_id,p_user_id,v_person_id,'active');

  update core.user_profiles
  set display_name=nullif(trim(p_display_name),''),updated_at=now()
  where user_id=p_user_id;

  return v_membership_id;
end;
$function$;

revoke all on function public.nexus_register_username_group_user(uuid,uuid,text,text,text,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.nexus_register_username_group_user(uuid,uuid,text,text,text,uuid,uuid,text,uuid) to service_role;

create or replace function public.nexus_hr_list_linkable_employees(
  p_tenant_id uuid,
  p_actor_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, core, hr, public
as $function$
declare
  v_all jsonb;
  v_linkable jsonb;
begin
  v_all := public.nexus_hr_list_employees(p_tenant_id,p_actor_user_id,null);
  select coalesce(jsonb_agg(
    emp.value || jsonb_build_object(
      'employments',
      coalesce((
        select jsonb_agg(em.value)
        from jsonb_array_elements(coalesce(emp.value->'employments','[]'::jsonb)) em(value)
        where em.value->>'status'='active'
      ),'[]'::jsonb)
    )
  ),'[]'::jsonb)
  into v_linkable
  from jsonb_array_elements(coalesce(v_all->'employees','[]'::jsonb)) emp(value)
  where emp.value->>'status'='active'
    and exists (
      select 1
      from jsonb_array_elements(coalesce(emp.value->'employments','[]'::jsonb)) em(value)
      where em.value->>'status'='active'
    )
    and not exists (
      select 1 from core.user_person_links upl
      where upl.tenant_id=p_tenant_id
        and upl.person_id=(emp.value->>'person_party_id')::uuid
        and upl.status='active'
    );

  return jsonb_build_object('success',true,'employees',v_linkable);
end;
$function$;

revoke all on function public.nexus_hr_list_linkable_employees(uuid,uuid) from public, anon, authenticated;
grant execute on function public.nexus_hr_list_linkable_employees(uuid,uuid) to service_role;
