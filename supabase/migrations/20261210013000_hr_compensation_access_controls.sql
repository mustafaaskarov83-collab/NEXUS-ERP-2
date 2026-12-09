-- Salary access is a separate sensitive permission, not implied by general HR access.
insert into core.permissions(id,code,module_code,description,is_sensitive,status,created_at)
values
  (gen_random_uuid(),'hr.compensation.read','hr','View salary and compensation details',true,'active',now()),
  (gen_random_uuid(),'hr.compensation.manage','hr','Create and update salary and compensation details',true,'active',now())
on conflict (code) do update set
  description=excluded.description,is_sensitive=true,status='active';

insert into core.role_permissions(tenant_id,role_id,permission_id)
select r.tenant_id,r.id,p.id
from core.roles r cross join core.permissions p
where r.tenant_id='6810e02b-5357-4b29-a91d-b35c7535685c'
  and r.code='group_owner'
  and p.code in ('hr.compensation.read','hr.compensation.manage')
on conflict (tenant_id,role_id,permission_id) do nothing;

create or replace function public.nexus_hr_get_employee_card(p_tenant_id uuid,p_actor_user_id uuid,p_employee_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','core','parties','hr','public'
as $function$
declare
  v_result jsonb;
  v_can_read_compensation boolean;
  v_can_manage_compensation boolean;
begin
  if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.employees.read') then
    raise exception 'Insufficient permission to view the full employee card' using errcode='42501';
  end if;
  v_can_manage_compensation:=hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.compensation.manage');
  v_can_read_compensation:=v_can_manage_compensation or hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.compensation.read');

  select jsonb_build_object(
    'id',e.id,'tenant_id',e.tenant_id,'employee_number',e.employee_number,'status',e.status,'notes',e.notes,
    'created_at',e.created_at,'updated_at',e.updated_at,
    'can_view_compensation',v_can_read_compensation,'can_manage_compensation',v_can_manage_compensation,
    'person',jsonb_build_object(
      'party_id',pe.party_id,'family_name',pe.family_name,'given_name',pe.given_name,'middle_name',pe.middle_name,
      'birth_date',pe.birth_date,'tax_id',pe.tax_id,'id_document_type',pe.id_document_type,
      'id_document_series',pe.id_document_series,'id_document_number',pe.id_document_number,
      'id_document_issuer',pe.id_document_issuer,'id_document_issue_date',pe.id_document_issue_date,
      'phone_primary',pe.phone_primary,'phone_additional',pe.phone_additional,'email',pe.email,
      'registration_address',pe.registration_address,'actual_address',pe.actual_address,'gender',pe.gender,
      'photo_storage_path',pe.photo_storage_path
    ),
    'employments',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',em.id,'company_id',em.company_id,'company_name',cp.display_name,
        'organizational_unit_id',em.organizational_unit_id,
        'organizational_unit_name',(select ou.name from core.organizational_units ou where ou.tenant_id=em.tenant_id and ou.id=em.organizational_unit_id),
        'position_id',em.position_id,'position_name',(select pos.name from hr.positions pos where pos.tenant_id=em.tenant_id and pos.id=em.position_id),
        'employment_type',em.employment_type,'status',em.status,'start_date',em.start_date,'end_date',em.end_date,
        'hiring_order_number',em.hiring_order_number,'hiring_order_date',em.hiring_order_date,
        'employment_contract_number',em.employment_contract_number,'employment_contract_date',em.employment_contract_date,
        'employment_contract_end_date',em.employment_contract_end_date,'work_schedule',em.work_schedule,
        'salary_amount',case when v_can_read_compensation then em.salary_amount else null end,
        'salary_currency',case when v_can_read_compensation then em.salary_currency else null end
      ) order by em.start_date desc)
      from hr.employments em
      join core.companies co on co.tenant_id=em.tenant_id and co.id=em.company_id
      join parties.parties cp on cp.tenant_id=co.tenant_id and cp.id=co.party_id
      where em.tenant_id=e.tenant_id and em.employee_id=e.id
    ),'[]'::jsonb),
    'personal_history',coalesce((
      select jsonb_agg(jsonb_build_object('id',ev.id,'previous_values',ev.previous_values,'new_values',ev.new_values,'reason',ev.reason,'recorded_by_user_id',ev.recorded_by_user_id,'created_at',ev.created_at) order by ev.created_at desc)
      from hr.employee_personal_events ev where ev.tenant_id=e.tenant_id and ev.employee_id=e.id
    ),'[]'::jsonb),
    'employment_history',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',ev.id,'employment_id',ev.employment_id,'event_type',ev.event_type,'effective_date',ev.effective_date,
        'previous_values',case when v_can_read_compensation then ev.previous_values else ev.previous_values-'salary_amount'-'salary_currency' end,
        'new_values',case when v_can_read_compensation then ev.new_values else ev.new_values-'salary_amount'-'salary_currency' end,
        'reason',ev.reason,'created_at',ev.created_at
      ) order by ev.effective_date desc,ev.created_at desc)
      from hr.employment_events ev
      where ev.tenant_id=e.tenant_id and ev.employment_id in (select em.id from hr.employments em where em.tenant_id=e.tenant_id and em.employee_id=e.id)
    ),'[]'::jsonb),
    'employment_options',jsonb_build_object(
      'organizational_units',coalesce((select jsonb_agg(jsonb_build_object('id',ou.id,'company_id',ou.company_id,'code',ou.code,'name',ou.name) order by ou.name) from core.organizational_units ou where ou.tenant_id=e.tenant_id and ou.status='active'),'[]'::jsonb),
      'positions',coalesce((select jsonb_agg(jsonb_build_object('id',pos.id,'company_id',pos.company_id,'code',pos.code,'name',pos.name) order by pos.name) from hr.positions pos where pos.tenant_id=e.tenant_id and pos.status='active'),'[]'::jsonb)
    )
  ) into v_result
  from hr.employees e join parties.persons pe on pe.tenant_id=e.tenant_id and pe.party_id=e.person_party_id
  where e.tenant_id=p_tenant_id and e.id=p_employee_id;
  if v_result is null then raise exception 'Employee not found' using errcode='P0002'; end if;
  return jsonb_build_object('success',true,'employee',v_result);
end;
$function$;

create or replace function public.nexus_hr_update_employment(
  p_tenant_id uuid,p_actor_user_id uuid,p_employment_id uuid,p_employment_data jsonb,p_effective_date date,p_reason text
) returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','core','hr','public'
as $function$
declare
  v_old jsonb; v_new jsonb; v_changed_old jsonb:='{}'::jsonb; v_changed_new jsonb:='{}'::jsonb;
  v_changed_fields jsonb; v_key text; v_allowed text[]:=array[
    'company_id','organizational_unit_id','position_id','employment_type','status','start_date','end_date',
    'hiring_order_number','hiring_order_date','employment_contract_number','employment_contract_date',
    'employment_contract_end_date','work_schedule','salary_amount','salary_currency'
  ];
  v_event_type text; v_event_date date:=coalesce(p_effective_date,current_date);
begin
  if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage') then
    raise exception 'Insufficient permission to manage employments' using errcode='42501';
  end if;
  if p_employment_data is null or jsonb_typeof(p_employment_data)<>'object' then
    raise exception 'Employment data object is required' using errcode='22023';
  end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'A reason is required for employment changes' using errcode='22023'; end if;
  if (p_employment_data?'salary_amount' or p_employment_data?'salary_currency')
     and not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.compensation.manage') then
    raise exception 'Insufficient permission to update compensation' using errcode='42501';
  end if;
  for v_key in select jsonb_object_keys(p_employment_data) loop
    if not (v_key=any(v_allowed)) then raise exception 'Unsupported employment field: %',v_key using errcode='22023'; end if;
  end loop;
  select jsonb_build_object(
    'company_id',em.company_id,'organizational_unit_id',em.organizational_unit_id,'position_id',em.position_id,
    'employment_type',em.employment_type,'status',em.status,'start_date',em.start_date,'end_date',em.end_date,
    'hiring_order_number',em.hiring_order_number,'hiring_order_date',em.hiring_order_date,
    'employment_contract_number',em.employment_contract_number,'employment_contract_date',em.employment_contract_date,
    'employment_contract_end_date',em.employment_contract_end_date,'work_schedule',em.work_schedule,
    'salary_amount',em.salary_amount,'salary_currency',em.salary_currency
  ) into v_old from hr.employments em where em.tenant_id=p_tenant_id and em.id=p_employment_id for update;
  if v_old is null then raise exception 'Employment not found' using errcode='P0002'; end if;
  if coalesce(p_employment_data->>'status',v_old->>'status')='ended'
     and v_old->>'status' is distinct from 'ended'
     and not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.employments.terminate') then
    raise exception 'Insufficient permission to terminate employment' using errcode='42501';
  end if;
  update hr.employments em set
    company_id=case when p_employment_data?'company_id' then nullif(p_employment_data->>'company_id','')::uuid else em.company_id end,
    organizational_unit_id=case when p_employment_data?'organizational_unit_id' then nullif(p_employment_data->>'organizational_unit_id','')::uuid else em.organizational_unit_id end,
    position_id=case when p_employment_data?'position_id' then nullif(p_employment_data->>'position_id','')::uuid else em.position_id end,
    employment_type=case when p_employment_data?'employment_type' then p_employment_data->>'employment_type' else em.employment_type end,
    status=case when p_employment_data?'status' then p_employment_data->>'status' else em.status end,
    start_date=case when p_employment_data?'start_date' then (p_employment_data->>'start_date')::date else em.start_date end,
    end_date=case when p_employment_data?'end_date' then nullif(p_employment_data->>'end_date','')::date else em.end_date end,
    hiring_order_number=case when p_employment_data?'hiring_order_number' then nullif(btrim(p_employment_data->>'hiring_order_number'),'') else em.hiring_order_number end,
    hiring_order_date=case when p_employment_data?'hiring_order_date' then nullif(p_employment_data->>'hiring_order_date','')::date else em.hiring_order_date end,
    employment_contract_number=case when p_employment_data?'employment_contract_number' then nullif(btrim(p_employment_data->>'employment_contract_number'),'') else em.employment_contract_number end,
    employment_contract_date=case when p_employment_data?'employment_contract_date' then nullif(p_employment_data->>'employment_contract_date','')::date else em.employment_contract_date end,
    employment_contract_end_date=case when p_employment_data?'employment_contract_end_date' then nullif(p_employment_data->>'employment_contract_end_date','')::date else em.employment_contract_end_date end,
    work_schedule=case when p_employment_data?'work_schedule' then nullif(btrim(p_employment_data->>'work_schedule'),'') else em.work_schedule end,
    salary_amount=case when p_employment_data?'salary_amount' then nullif(p_employment_data->>'salary_amount','')::numeric else em.salary_amount end,
    salary_currency=case when p_employment_data?'salary_currency' then upper(p_employment_data->>'salary_currency') else em.salary_currency end,
    updated_at=now()
  where em.tenant_id=p_tenant_id and em.id=p_employment_id;
  select jsonb_build_object(
    'company_id',em.company_id,'organizational_unit_id',em.organizational_unit_id,'position_id',em.position_id,
    'employment_type',em.employment_type,'status',em.status,'start_date',em.start_date,'end_date',em.end_date,
    'hiring_order_number',em.hiring_order_number,'hiring_order_date',em.hiring_order_date,
    'employment_contract_number',em.employment_contract_number,'employment_contract_date',em.employment_contract_date,
    'employment_contract_end_date',em.employment_contract_end_date,'work_schedule',em.work_schedule,
    'salary_amount',em.salary_amount,'salary_currency',em.salary_currency
  ) into v_new from hr.employments em where em.tenant_id=p_tenant_id and em.id=p_employment_id;
  foreach v_key in array v_allowed loop
    if (v_old->v_key) is distinct from (v_new->v_key) then
      v_changed_old:=v_changed_old||jsonb_build_object(v_key,v_old->v_key);
      v_changed_new:=v_changed_new||jsonb_build_object(v_key,v_new->v_key);
    end if;
  end loop;
  select coalesce(jsonb_agg(field),'[]'::jsonb) into v_changed_fields from jsonb_object_keys(v_changed_new) as keys(field);
  if v_changed_new<>'{}'::jsonb then
    v_event_type:=case
      when v_old->>'status' is distinct from v_new->>'status' and v_new->>'status'='ended' then 'terminated'
      when v_old->>'company_id' is distinct from v_new->>'company_id' or v_old->>'organizational_unit_id' is distinct from v_new->>'organizational_unit_id' then 'transferred'
      when v_old->>'position_id' is distinct from v_new->>'position_id' then 'position_changed'
      when v_old->>'status' is distinct from v_new->>'status' then 'status_changed'
      else 'data_corrected' end;
    insert into hr.employment_events(tenant_id,employment_id,event_type,effective_date,previous_values,new_values,reason,recorded_by_user_id)
    values(p_tenant_id,p_employment_id,v_event_type,v_event_date,v_changed_old,v_changed_new,nullif(btrim(p_reason),''),p_actor_user_id);
  end if;
  return jsonb_build_object('success',true,'changed_fields',v_changed_fields,'event_type',case when v_changed_new='{}'::jsonb then null else v_event_type end);
end;
$function$;

revoke all on function public.nexus_hr_get_employee_card(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.nexus_hr_get_employee_card(uuid,uuid,uuid) to service_role;
revoke all on function public.nexus_hr_update_employment(uuid,uuid,uuid,jsonb,date,text) from public,anon,authenticated;
grant execute on function public.nexus_hr_update_employment(uuid,uuid,uuid,jsonb,date,text) to service_role;
