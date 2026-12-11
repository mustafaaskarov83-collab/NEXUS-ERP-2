
-- Scope-aware authorization for HR operations.
create or replace function hr.actor_has_permission(
  p_tenant_id uuid, p_actor_user_id uuid, p_permission_code text,
  p_company_id uuid default null, p_organizational_unit_id uuid default null
)
returns boolean language sql stable security definer
set search_path = pg_catalog, core, hr
as $function$
  with eligible_actor as (
    select tm.id as tenant_membership_id, tm.user_id
    from core.tenant_memberships tm
    join core.user_profiles up on up.user_id=tm.user_id and up.status='active'
    join core.tenants t on t.id=tm.tenant_id and t.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id
      and tm.status='active' and (tm.ended_at is null or tm.ended_at>now())
  ),
  target_valid as (
    select 1 where
      (p_company_id is null and p_organizational_unit_id is null)
      or (
        p_company_id is not null
        and exists(select 1 from core.companies c where c.tenant_id=p_tenant_id and c.id=p_company_id and c.status='active')
        and exists(
          select 1 from core.company_memberships cm
          join eligible_actor ea on ea.tenant_membership_id=cm.tenant_membership_id
          where cm.tenant_id=p_tenant_id and cm.company_id=p_company_id and cm.user_id=ea.user_id
            and cm.status='active' and (cm.ended_at is null or cm.ended_at>now())
        )
        and (p_organizational_unit_id is null or exists(
          select 1 from core.organizational_units ou
          where ou.tenant_id=p_tenant_id and ou.id=p_organizational_unit_id and ou.status='active'
            and (ou.company_id is null or ou.company_id=p_company_id)
        ))
      )
  ),
  blocked as (
    select 1 from core.access_revocations ar
    join eligible_actor ea on ea.user_id=ar.user_id
    where ar.tenant_id=p_tenant_id and ar.status='active'
      and (ar.expires_at is null or ar.expires_at>now())
      and (ar.scope_type='tenant'
        or (ar.scope_type='company' and ar.company_id=p_company_id)
        or (ar.scope_type='organizational_unit' and ar.organizational_unit_id=p_organizational_unit_id))
  ),
  role_grant as (
    select 1 from eligible_actor ea
    join core.role_assignments ra on ra.tenant_id=p_tenant_id and ra.tenant_membership_id=ea.tenant_membership_id
      and ra.status='active' and ra.valid_from<=now() and (ra.valid_until is null or ra.valid_until>now())
    join core.roles r on r.tenant_id=ra.tenant_id and r.id=ra.role_id and r.status='active' and r.scope_type=ra.scope_type
    join core.role_permissions rp on rp.tenant_id=r.tenant_id and rp.role_id=r.id
    join core.permissions perm on perm.id=rp.permission_id and perm.code=p_permission_code and perm.status='active'
    where (ra.scope_type='tenant' and ra.company_id is null and ra.organizational_unit_id is null)
      or (ra.scope_type='company' and ra.company_id=p_company_id and p_company_id is not null and ra.organizational_unit_id is null)
      or (ra.scope_type='organizational_unit' and ra.company_id=p_company_id
          and ra.organizational_unit_id=p_organizational_unit_id
          and p_company_id is not null and p_organizational_unit_id is not null)
  )
  select p_tenant_id is not null and p_actor_user_id is not null and p_permission_code is not null
    and exists(select 1 from eligible_actor) and exists(select 1 from target_valid)
    and not exists(select 1 from blocked) and exists(select 1 from role_grant);
$function$;

revoke all on function hr.actor_has_permission(uuid,uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function hr.actor_has_permission(uuid,uuid,text,uuid,uuid) to service_role;

create or replace function public.nexus_hr_create_position(
  p_tenant_id uuid, p_actor_user_id uuid, p_company_id uuid, p_code text, p_name text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, core, hr, public
as $function$
declare v_id uuid;
begin
  if not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.positions.manage',p_company_id,null) then
    raise exception 'Insufficient permission to manage positions in this company' using errcode='42501';
  end if;
  if nullif(btrim(p_code),'') is null or nullif(btrim(p_name),'') is null then
    raise exception 'Position code and name are required' using errcode='22023';
  end if;
  if p_company_id is not null and not exists(
    select 1 from core.companies where tenant_id=p_tenant_id and id=p_company_id and status='active'
  ) then raise exception 'Company not found or inactive' using errcode='22023'; end if;
  insert into hr.positions(tenant_id,company_id,code,name,status)
  values(p_tenant_id,p_company_id,lower(btrim(p_code)),btrim(p_name),'active')
  returning id into v_id;
  return jsonb_build_object('success',true,'position_id',v_id);
end;
$function$;

do $patch$
declare v_def text; v_old text; v_new text;
begin
  v_def:=pg_get_functiondef('public.nexus_hr_manage_staffing_position(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid,numeric,numeric,text,text)'::regprocedure);
  v_old:=$old$  if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage') then
    raise exception 'Insufficient permission to manage staffing schedule' using errcode='42501';
  end if;
$old$;
  if position('hr.actor_has_permission(p_tenant_id,p_actor_user_id,' in v_def)=0 then
    if position(v_old in v_def)=0 then raise exception 'Staffing manage guard not found'; end if;
    v_def:=replace(v_def,v_old,'');
    v_old:=$old$    insert into hr.staffing_positions(tenant_id,company_id,department_unit_id,subdivision_unit_id,position_id,approved_units,reference_salary,status)
$old$;
    v_new:=$new$    if not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',p_company_id,p_department_unit_id) then
      raise exception 'Insufficient permission to manage staffing in this company and department' using errcode='42501';
    end if;
    insert into hr.staffing_positions(tenant_id,company_id,department_unit_id,subdivision_unit_id,position_id,approved_units,reference_salary,status)
$new$;
    if position(v_old in v_def)=0 then raise exception 'Staffing create insertion point not found'; end if;
    v_def:=replace(v_def,v_old,v_new);
    v_old:=$old$    v_id:=p_staffing_position_id;
    if p_action='archive' then
$old$;
    v_new:=$new$    v_id:=p_staffing_position_id;
    if not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',
      coalesce(p_company_id,(v_old->>'company_id')::uuid),
      coalesce(p_department_unit_id,(v_old->>'department_unit_id')::uuid)) then
      raise exception 'Insufficient permission to manage staffing in this company and department' using errcode='42501';
    end if;
    if p_action='archive' then
$new$;
    if position(v_old in v_def)=0 then raise exception 'Staffing update insertion point not found'; end if;
    v_def:=replace(v_def,v_old,v_new);
  end if;
  execute v_def;

  v_def:=pg_get_functiondef('public.nexus_hr_list_staffing_positions(uuid,uuid)'::regprocedure);
  v_old:=$old$ if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read')
    and not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage') then
  raise exception 'Insufficient permission to view staffing schedule' using errcode='42501';
 end if;
$old$;
  if position('hr.actor_has_permission(p_tenant_id,p_actor_user_id,' in v_def)=0 then
    v_new:=$new$ if not exists(
    select 1 from hr.staffing_positions sp
    where sp.tenant_id=p_tenant_id and sp.status<>'archived'
      and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',sp.company_id,sp.department_unit_id)
        or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',sp.company_id,sp.department_unit_id))
  ) then
  raise exception 'Insufficient permission to view staffing schedule' using errcode='42501';
 end if;
$new$;
    if position(v_old in v_def)=0 then raise exception 'Staffing list guard not found'; end if;
    v_def:=replace(v_def,v_old,v_new);
    v_old:=$old$where sp.tenant_id=p_tenant_id and sp.status<>'archived';
$old$;
    v_new:=$new$where sp.tenant_id=p_tenant_id and sp.status<>'archived'
   and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',sp.company_id,sp.department_unit_id)
     or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',sp.company_id,sp.department_unit_id));
$new$;
    if position(v_old in v_def)=0 then raise exception 'Staffing list row filter not found'; end if;
    v_def:=replace(v_def,v_old,v_new);
    v_old:=$old$where c.tenant_id=p_tenant_id and c.status='active';
$old$;
    v_new:=$new$where c.tenant_id=p_tenant_id and c.status='active'
 and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',c.id,null)
   or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',c.id,null)
   or exists(select 1 from core.organizational_units ou
     where ou.tenant_id=p_tenant_id and ou.status='active' and (ou.company_id is null or ou.company_id=c.id)
       and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',c.id,ou.id)
         or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',c.id,ou.id))));
$new$;
    if position(v_old in v_def)=0 then raise exception 'Staffing company filter not found'; end if;
    v_def:=replace(v_def,v_old,v_new);
  end if;
  execute v_def;
end;
$patch$;
