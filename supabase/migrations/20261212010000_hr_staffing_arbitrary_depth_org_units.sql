CREATE OR REPLACE FUNCTION public.nexus_hr_manage_staffing_position(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_action text,
  p_staffing_position_id uuid,
  p_company_id uuid,
  p_department_unit_id uuid,
  p_subdivision_unit_id uuid,
  p_position_id uuid,
  p_approved_units numeric,
  p_reference_salary numeric,
  p_status text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'core', 'hr', 'audit', 'public'
AS $function$
declare
  v_old jsonb;
  v_new jsonb;
  v_id uuid;
  v_event text;
  v_occupied numeric(8,2);
begin
  if p_action not in ('create','update','archive') then
    raise exception 'Unsupported staffing action' using errcode='22023';
  end if;
  if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage') then
    raise exception 'Insufficient permission to manage staffing schedule' using errcode='42501';
  end if;
  if nullif(btrim(p_reason),'') is null then
    raise exception 'A reason is required' using errcode='22023';
  end if;

  if p_action='create' then
    if p_company_id is null or p_department_unit_id is null or p_position_id is null
       or p_approved_units is null or p_approved_units<=0 then
      raise exception 'Company, department, position and approved units are required' using errcode='22023';
    end if;
    if not exists(select 1 from core.companies where tenant_id=p_tenant_id and id=p_company_id and status='active') then
      raise exception 'Company not found or inactive' using errcode='22023';
    end if;
    if not exists(
      select 1 from core.organizational_units
      where tenant_id=p_tenant_id and id=p_department_unit_id and status='active'
        and (company_id is null or company_id=p_company_id)
    ) then
      raise exception 'Department not found or inactive' using errcode='22023';
    end if;
    if p_subdivision_unit_id is not null then
      if p_subdivision_unit_id=p_department_unit_id or not exists(
        with recursive descendants(id,parent_unit_id) as (
          select u.id,u.parent_unit_id
          from core.organizational_units u
          where u.tenant_id=p_tenant_id and u.id=p_department_unit_id and u.status='active'
            and (u.company_id is null or u.company_id=p_company_id)
          union
          select child.id,child.parent_unit_id
          from core.organizational_units child
          join descendants parent on child.parent_unit_id=parent.id
          where child.tenant_id=p_tenant_id and child.status='active'
            and (child.company_id is null or child.company_id=p_company_id)
        )
        select 1 from descendants where id=p_subdivision_unit_id
      ) then
        raise exception 'Subdivision must be a descendant of the selected organizational unit and belong to the selected company' using errcode='22023';
      end if;
    end if;
    if not exists(select 1 from hr.positions where tenant_id=p_tenant_id and id=p_position_id and status='active' and (company_id is null or company_id=p_company_id)) then
      raise exception 'Position not found or inactive for this company' using errcode='22023';
    end if;
    insert into hr.staffing_positions(tenant_id,company_id,department_unit_id,subdivision_unit_id,position_id,approved_units,reference_salary,status)
    values(p_tenant_id,p_company_id,p_department_unit_id,p_subdivision_unit_id,p_position_id,p_approved_units,p_reference_salary,coalesce(p_status,'active'))
    returning id into v_id;
    v_event:='created';
    v_old:='{}'::jsonb;
  else
    select jsonb_build_object('company_id',company_id,'department_unit_id',department_unit_id,
      'subdivision_unit_id',subdivision_unit_id,'position_id',position_id,
      'approved_units',approved_units,'reference_salary',reference_salary,'status',status)
    into v_old
    from hr.staffing_positions
    where tenant_id=p_tenant_id and id=p_staffing_position_id
    for update;
    if v_old is null then raise exception 'Staffing position not found' using errcode='P0002'; end if;
    v_id:=p_staffing_position_id;
    if p_action='archive' then
      if hr.staffing_occupied_units(p_tenant_id,v_id)>0 then
        raise exception 'Cannot archive a staffing position while it has occupied units' using errcode='23514';
      end if;
      update hr.staffing_positions set status='archived',updated_at=now()
      where tenant_id=p_tenant_id and id=v_id;
      v_event:='archived';
    else
      if p_company_id is not null and p_department_unit_id is not null then
        if not exists(
          select 1 from core.organizational_units
          where tenant_id=p_tenant_id and id=p_department_unit_id and status='active'
            and (company_id is null or company_id=p_company_id)
        ) then
          raise exception 'Department not found or inactive' using errcode='22023';
        end if;
      end if;
      if p_subdivision_unit_id is not null then
        if p_subdivision_unit_id=coalesce(p_department_unit_id,(v_old->>'department_unit_id')::uuid)
           or not exists(
          with recursive descendants(id,parent_unit_id) as (
            select u.id,u.parent_unit_id
            from core.organizational_units u
            where u.tenant_id=p_tenant_id
              and u.id=coalesce(p_department_unit_id,(v_old->>'department_unit_id')::uuid)
              and u.status='active'
              and (u.company_id is null or u.company_id=coalesce(p_company_id,(v_old->>'company_id')::uuid))
            union
            select child.id,child.parent_unit_id
            from core.organizational_units child
            join descendants parent on child.parent_unit_id=parent.id
            where child.tenant_id=p_tenant_id and child.status='active'
              and (child.company_id is null or child.company_id=coalesce(p_company_id,(v_old->>'company_id')::uuid))
          )
          select 1 from descendants where id=p_subdivision_unit_id
        ) then
          raise exception 'Subdivision must be a descendant of the selected organizational unit and belong to the selected company' using errcode='22023';
        end if;
      end if;
      update hr.staffing_positions set
        company_id=coalesce(p_company_id,company_id),
        department_unit_id=coalesce(p_department_unit_id,department_unit_id),
        subdivision_unit_id=p_subdivision_unit_id,
        position_id=coalesce(p_position_id,position_id),
        approved_units=coalesce(p_approved_units,approved_units),
        reference_salary=p_reference_salary,
        status=coalesce(p_status,status),
        updated_at=now()
      where tenant_id=p_tenant_id and id=v_id;
      v_event:='updated';
    end if;
  end if;

  select jsonb_build_object('company_id',company_id,'department_unit_id',department_unit_id,
    'subdivision_unit_id',subdivision_unit_id,'position_id',position_id,
    'approved_units',approved_units,'reference_salary',reference_salary,'status',status)
  into v_new from hr.staffing_positions where tenant_id=p_tenant_id and id=v_id;

  insert into hr.staffing_position_events(tenant_id,staffing_position_id,event_type,previous_values,new_values,reason,recorded_by_user_id)
  values(p_tenant_id,v_id,v_event,coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),btrim(p_reason),p_actor_user_id);

  v_occupied:=hr.staffing_occupied_units(p_tenant_id,v_id);
  return jsonb_build_object('success',true,'staffing_position_id',v_id,'occupied_units',v_occupied,
    'vacant_units',case when v_new is null then 0 else (v_new->>'approved_units')::numeric-v_occupied end);
end;
$function$;
