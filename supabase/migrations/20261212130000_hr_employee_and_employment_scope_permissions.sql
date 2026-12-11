-- Scope-aware authorization for employee cards, compensation, and employment changes.

CREATE OR REPLACE FUNCTION public.nexus_hr_get_employee_card(p_tenant_id uuid, p_actor_user_id uuid, p_employee_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core', 'parties', 'hr', 'public'
AS $function$
declare v_result jsonb; v_can_read_compensation boolean; v_can_manage_compensation boolean;
begin
 if not exists (
   select 1 from hr.employments em
   where em.tenant_id=p_tenant_id and em.employee_id=p_employee_id
     and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employees.read',em.company_id,em.organizational_unit_id)
       or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage',em.company_id,em.organizational_unit_id))
 ) then
  raise exception 'Insufficient permission to view this employee in the selected company scope' using errcode='42501';
 end if;
 v_can_manage_compensation:=exists (
   select 1 from hr.employments em where em.tenant_id=p_tenant_id and em.employee_id=p_employee_id
     and hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.compensation.manage',em.company_id,em.organizational_unit_id)
 );
 v_can_read_compensation:=v_can_manage_compensation or exists (
   select 1 from hr.employments em where em.tenant_id=p_tenant_id and em.employee_id=p_employee_id
     and hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.compensation.read',em.company_id,em.organizational_unit_id)
 );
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
    'staffing_position_id',em.staffing_position_id,'staffing_fraction',em.staffing_fraction,
    'employment_type',em.employment_type,'status',em.status,'start_date',em.start_date,'end_date',em.end_date,
    'hiring_order_number',em.hiring_order_number,'hiring_order_date',em.hiring_order_date,
    'employment_contract_number',em.employment_contract_number,'employment_contract_date',em.employment_contract_date,
    'employment_contract_end_date',em.employment_contract_end_date,'work_schedule',em.work_schedule,
    'salary_amount',case when hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.compensation.read',em.company_id,em.organizational_unit_id)
      or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.compensation.manage',em.company_id,em.organizational_unit_id)
      then em.salary_amount else null end,
    'salary_currency',case when hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.compensation.read',em.company_id,em.organizational_unit_id)
      or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.compensation.manage',em.company_id,em.organizational_unit_id)
      then em.salary_currency else null end
   ) order by em.start_date desc)
   from hr.employments em join core.companies co on co.tenant_id=em.tenant_id and co.id=em.company_id
   join parties.parties cp on cp.tenant_id=co.tenant_id and cp.id=co.party_id
   where em.tenant_id=e.tenant_id and em.employee_id=e.id
     and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employees.read',em.company_id,em.organizational_unit_id)
       or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage',em.company_id,em.organizational_unit_id))
  ),'[]'::jsonb),
  'personal_history',coalesce((
   select jsonb_agg(jsonb_build_object('id',ev.id,'previous_values',ev.previous_values,'new_values',ev.new_values,'reason',ev.reason,'recorded_by_user_id',ev.recorded_by_user_id,'created_at',ev.created_at) order by ev.created_at desc)
   from hr.employee_personal_events ev where ev.tenant_id=e.tenant_id and ev.employee_id=e.id
  ),'[]'::jsonb),
  'employment_history',coalesce((
   select jsonb_agg(jsonb_build_object('id',ev.id,'employment_id',ev.employment_id,'event_type',ev.event_type,'effective_date',ev.effective_date,
    'previous_values',case when v_can_read_compensation then ev.previous_values else ev.previous_values-'salary_amount'-'salary_currency' end,
    'new_values',case when v_can_read_compensation then ev.new_values else ev.new_values-'salary_amount'-'salary_currency' end,
    'reason',ev.reason,'created_at',ev.created_at) order by ev.effective_date desc,ev.created_at desc)
   from hr.employment_events ev
   join hr.employments em on em.tenant_id=ev.tenant_id and em.id=ev.employment_id
   where ev.tenant_id=e.tenant_id and em.employee_id=e.id
     and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employees.read',em.company_id,em.organizational_unit_id)
       or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage',em.company_id,em.organizational_unit_id))
  ),'[]'::jsonb),
  'employment_options',jsonb_build_object(
   'organizational_units',coalesce((select jsonb_agg(jsonb_build_object('id',ou.id,'company_id',ou.company_id,'code',ou.code,'name',ou.name) order by ou.name) from core.organizational_units ou where ou.tenant_id=e.tenant_id and ou.status='active'),'[]'::jsonb),
   'positions',coalesce((select jsonb_agg(jsonb_build_object('id',pos.id,'company_id',pos.company_id,'code',pos.code,'name',pos.name) order by pos.name) from hr.positions pos where pos.tenant_id=e.tenant_id and pos.status='active'),'[]'::jsonb),
   'staffing_positions',coalesce((select jsonb_agg(jsonb_build_object('id',sp.id,'company_id',sp.company_id,'department_unit_id',sp.department_unit_id,'subdivision_unit_id',sp.subdivision_unit_id,'position_id',sp.position_id,'position_name',pos.name,'approved_units',sp.approved_units,'occupied_units',hr.staffing_occupied_units(sp.tenant_id,sp.id),'vacant_units',sp.approved_units-hr.staffing_occupied_units(sp.tenant_id,sp.id)) order by pos.name)
    from hr.staffing_positions sp join hr.positions pos on pos.tenant_id=sp.tenant_id and pos.id=sp.position_id
    where sp.tenant_id=e.tenant_id and sp.status='active'),'[]'::jsonb)
  )
 ) into v_result
 from hr.employees e join parties.persons pe on pe.tenant_id=e.tenant_id and pe.party_id=e.person_party_id
 where e.tenant_id=p_tenant_id and e.id=p_employee_id;
 if v_result is null then raise exception 'Employee not found' using errcode='P0002'; end if;
 return jsonb_build_object('success',true,'employee',v_result);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.nexus_hr_update_employee_card(p_tenant_id uuid, p_actor_user_id uuid, p_employee_id uuid, p_personal_data jsonb, p_notes text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core', 'parties', 'hr', 'public'
AS $function$
declare
  v_party_id uuid; v_old jsonb; v_new jsonb; v_old_notes text;
  v_changed_old jsonb := '{}'::jsonb; v_changed_new jsonb := '{}'::jsonb;
  v_key text; v_changed_fields jsonb;
  v_allowed text[] := array['family_name','given_name','middle_name','birth_date','tax_id','id_document_type','id_document_series','id_document_number','id_document_issuer','id_document_issue_date','phone_primary','phone_additional','email','registration_address','actual_address','gender'];
begin
  if not exists (
    select 1 from hr.employments em
    where em.tenant_id=p_tenant_id and em.employee_id=p_employee_id and em.status='active'
      and hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employees.update',em.company_id,em.organizational_unit_id)
  ) then
    raise exception 'Insufficient permission to update this employee in the selected company scope' using errcode='42501';
  end if;
  if p_personal_data is null or jsonb_typeof(p_personal_data)<>'object' then
    raise exception 'Personal data object is required' using errcode='22023';
  end if;
  for v_key in select jsonb_object_keys(p_personal_data) loop
    if not (v_key = any(v_allowed)) then raise exception 'Unsupported personal data field: %',v_key using errcode='22023'; end if;
  end loop;
  select e.person_party_id,e.notes,jsonb_build_object(
    'family_name',pe.family_name,'given_name',pe.given_name,'middle_name',pe.middle_name,
    'birth_date',pe.birth_date,'tax_id',pe.tax_id,'id_document_type',pe.id_document_type,
    'id_document_series',pe.id_document_series,'id_document_number',pe.id_document_number,
    'id_document_issuer',pe.id_document_issuer,'id_document_issue_date',pe.id_document_issue_date,
    'phone_primary',pe.phone_primary,'phone_additional',pe.phone_additional,'email',pe.email,
    'registration_address',pe.registration_address,'actual_address',pe.actual_address,'gender',pe.gender
  ) into v_party_id,v_old_notes,v_old
  from hr.employees e join parties.persons pe on pe.tenant_id=e.tenant_id and pe.party_id=e.person_party_id
  where e.tenant_id=p_tenant_id and e.id=p_employee_id for update of e,pe;
  if v_party_id is null then raise exception 'Employee not found' using errcode='P0002'; end if;
  update parties.persons set
    family_name=coalesce(nullif(btrim(p_personal_data->>'family_name'),''),family_name),
    given_name=coalesce(nullif(btrim(p_personal_data->>'given_name'),''),given_name),
    middle_name=case when p_personal_data ? 'middle_name' then nullif(btrim(p_personal_data->>'middle_name'),'') else middle_name end,
    birth_date=case when p_personal_data ? 'birth_date' then nullif(p_personal_data->>'birth_date','')::date else birth_date end,
    tax_id=case when p_personal_data ? 'tax_id' then nullif(btrim(p_personal_data->>'tax_id'),'') else tax_id end,
    id_document_type=case when p_personal_data ? 'id_document_type' then nullif(btrim(p_personal_data->>'id_document_type'),'') else id_document_type end,
    id_document_series=case when p_personal_data ? 'id_document_series' then nullif(btrim(p_personal_data->>'id_document_series'),'') else id_document_series end,
    id_document_number=case when p_personal_data ? 'id_document_number' then nullif(btrim(p_personal_data->>'id_document_number'),'') else id_document_number end,
    id_document_issuer=case when p_personal_data ? 'id_document_issuer' then nullif(btrim(p_personal_data->>'id_document_issuer'),'') else id_document_issuer end,
    id_document_issue_date=case when p_personal_data ? 'id_document_issue_date' then nullif(p_personal_data->>'id_document_issue_date','')::date else id_document_issue_date end,
    phone_primary=case when p_personal_data ? 'phone_primary' then nullif(btrim(p_personal_data->>'phone_primary'),'') else phone_primary end,
    phone_additional=case when p_personal_data ? 'phone_additional' then nullif(btrim(p_personal_data->>'phone_additional'),'') else phone_additional end,
    email=case when p_personal_data ? 'email' then nullif(btrim(p_personal_data->>'email'),'') else email end,
    registration_address=case when p_personal_data ? 'registration_address' then nullif(btrim(p_personal_data->>'registration_address'),'') else registration_address end,
    actual_address=case when p_personal_data ? 'actual_address' then nullif(btrim(p_personal_data->>'actual_address'),'') else actual_address end,
    gender=case when p_personal_data ? 'gender' then nullif(btrim(p_personal_data->>'gender'),'') else gender end
  where tenant_id=p_tenant_id and party_id=v_party_id;
  update parties.parties pa set display_name=concat_ws(' ',
    (select pe.family_name from parties.persons pe where pe.tenant_id=p_tenant_id and pe.party_id=v_party_id),
    (select pe.given_name from parties.persons pe where pe.tenant_id=p_tenant_id and pe.party_id=v_party_id),
    (select pe.middle_name from parties.persons pe where pe.tenant_id=p_tenant_id and pe.party_id=v_party_id)
  ),updated_at=now() where pa.tenant_id=p_tenant_id and pa.id=v_party_id;
  select jsonb_build_object(
    'family_name',family_name,'given_name',given_name,'middle_name',middle_name,'birth_date',birth_date,
    'tax_id',tax_id,'id_document_type',id_document_type,'id_document_series',id_document_series,
    'id_document_number',id_document_number,'id_document_issuer',id_document_issuer,
    'id_document_issue_date',id_document_issue_date,'phone_primary',phone_primary,
    'phone_additional',phone_additional,'email',email,'registration_address',registration_address,
    'actual_address',actual_address,'gender',gender
  ) into v_new from parties.persons where tenant_id=p_tenant_id and party_id=v_party_id;
  foreach v_key in array v_allowed loop
    if (v_old->v_key) is distinct from (v_new->v_key) then
      v_changed_old := v_changed_old || jsonb_build_object(v_key,v_old->v_key);
      v_changed_new := v_changed_new || jsonb_build_object(v_key,v_new->v_key);
    end if;
  end loop;
  if v_old_notes is distinct from p_notes then
    v_changed_old := v_changed_old || jsonb_build_object('notes',v_old_notes);
    v_changed_new := v_changed_new || jsonb_build_object('notes',p_notes);
  end if;
  if v_changed_new <> '{}'::jsonb then
    insert into hr.employee_personal_events(tenant_id,employee_id,previous_values,new_values,reason,recorded_by_user_id)
    values(p_tenant_id,p_employee_id,v_changed_old,v_changed_new,nullif(btrim(p_reason),''),p_actor_user_id);
  end if;
  update hr.employees set notes=p_notes,updated_at=now() where tenant_id=p_tenant_id and id=p_employee_id;
  select coalesce(jsonb_agg(field),'[]'::jsonb) into v_changed_fields
  from jsonb_object_keys(v_changed_new) as keys(field);
  return jsonb_build_object('success',true,'changed_fields',v_changed_fields);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.nexus_hr_update_employment(p_tenant_id uuid, p_actor_user_id uuid, p_employment_id uuid, p_employment_data jsonb, p_effective_date date, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core', 'hr', 'public'
AS $function$
declare
 v_old jsonb; v_new jsonb; v_changed_old jsonb:='{}'::jsonb; v_changed_new jsonb:='{}'::jsonb;
 v_changed_fields jsonb; v_key text;
 v_allowed text[]:=array[
  'company_id','organizational_unit_id','position_id','staffing_position_id','staffing_fraction',
  'employment_type','status','start_date','end_date','hiring_order_number','hiring_order_date',
  'employment_contract_number','employment_contract_date','employment_contract_end_date',
  'work_schedule','salary_amount','salary_currency'
 ];
 v_event_type text; v_event_date date:=coalesce(p_effective_date,current_date);
 v_staffing_company uuid; v_staffing_position uuid; v_staffing_department uuid; v_staffing_subdivision uuid;
begin
 if p_employment_data is null or jsonb_typeof(p_employment_data)<>'object' then
  raise exception 'Employment data object is required' using errcode='22023';
 end if;
 if nullif(btrim(p_reason),'') is null then raise exception 'A reason is required for employment changes' using errcode='22023'; end if;
 if (p_employment_data?'salary_amount' or p_employment_data?'salary_currency')
    and (
      not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.compensation.manage',
        (v_old->>'company_id')::uuid,(v_old->>'organizational_unit_id')::uuid)
      or not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.compensation.manage',
        coalesce(nullif(p_employment_data->>'company_id','')::uuid,(v_old->>'company_id')::uuid),
        coalesce(nullif(p_employment_data->>'organizational_unit_id','')::uuid,(v_old->>'organizational_unit_id')::uuid))
    ) then
  raise exception 'Insufficient permission to update compensation in both company scopes' using errcode='42501';
 end if;
 for v_key in select jsonb_object_keys(p_employment_data) loop
  if not (v_key=any(v_allowed)) then raise exception 'Unsupported employment field: %',v_key using errcode='22023'; end if;
 end loop;
 select jsonb_build_object(
  'company_id',em.company_id,'organizational_unit_id',em.organizational_unit_id,'position_id',em.position_id,
  'staffing_position_id',em.staffing_position_id,'staffing_fraction',em.staffing_fraction,
  'employment_type',em.employment_type,'status',em.status,'start_date',em.start_date,'end_date',em.end_date,
  'hiring_order_number',em.hiring_order_number,'hiring_order_date',em.hiring_order_date,
  'employment_contract_number',em.employment_contract_number,'employment_contract_date',em.employment_contract_date,
  'employment_contract_end_date',em.employment_contract_end_date,'work_schedule',em.work_schedule,
  'salary_amount',em.salary_amount,'salary_currency',em.salary_currency
 ) into v_old from hr.employments em
 where em.tenant_id=p_tenant_id and em.id=p_employment_id for update;
 if v_old is null then raise exception 'Employment not found' using errcode='P0002'; end if;
 if not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage',
   (v_old->>'company_id')::uuid,(v_old->>'organizational_unit_id')::uuid) then
   raise exception 'Insufficient permission to manage this employment in its current company scope' using errcode='42501';
 end if;
 if not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage',
   coalesce(nullif(p_employment_data->>'company_id','')::uuid,(v_old->>'company_id')::uuid),
   coalesce(nullif(p_employment_data->>'organizational_unit_id','')::uuid,(v_old->>'organizational_unit_id')::uuid)) then
   raise exception 'Insufficient permission to manage the destination company scope' using errcode='42501';
 end if;
 if coalesce(p_employment_data->>'status',v_old->>'status')='ended'
    and v_old->>'status' is distinct from 'ended'
    and not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.terminate',
      (v_old->>'company_id')::uuid,(v_old->>'organizational_unit_id')::uuid) then
  raise exception 'Insufficient permission to terminate employment in this company scope' using errcode='42501';
 end if;
 if p_employment_data ? 'staffing_position_id'
    and nullif(p_employment_data->>'staffing_position_id','') is not null then
  select company_id,position_id,department_unit_id,subdivision_unit_id
   into v_staffing_company,v_staffing_position,v_staffing_department,v_staffing_subdivision
  from hr.staffing_positions
  where tenant_id=p_tenant_id and id=(p_employment_data->>'staffing_position_id')::uuid and status='active'
  for update;
  if v_staffing_company is null then
   raise exception 'Selected staffing position is not active or does not exist' using errcode='22023';
  end if;
  if coalesce((p_employment_data->>'company_id')::uuid,(v_old->>'company_id')::uuid) is distinct from v_staffing_company then
   raise exception 'Staffing position belongs to another company' using errcode='23514';
  end if;
  if coalesce((p_employment_data->>'position_id')::uuid,(v_old->>'position_id')::uuid) is distinct from v_staffing_position then
   raise exception 'Employment position must match selected staffing position' using errcode='23514';
  end if;
  if p_employment_data ? 'organizational_unit_id' then
   if nullif(p_employment_data->>'organizational_unit_id','')::uuid is distinct from coalesce(v_staffing_subdivision,v_staffing_department) then
    raise exception 'Department/subdivision must match selected staffing position' using errcode='23514';
   end if;
  end if;
 end if;
 update hr.employments em set
  company_id=case when p_employment_data?'company_id' then nullif(p_employment_data->>'company_id','')::uuid else em.company_id end,
  organizational_unit_id=case when p_employment_data?'organizational_unit_id' then nullif(p_employment_data->>'organizational_unit_id','')::uuid else em.organizational_unit_id end,
  position_id=case when p_employment_data?'position_id' then nullif(p_employment_data->>'position_id','')::uuid else em.position_id end,
  staffing_position_id=case when p_employment_data?'staffing_position_id' then nullif(p_employment_data->>'staffing_position_id','')::uuid else em.staffing_position_id end,
  staffing_fraction=case when p_employment_data?'staffing_fraction' then (p_employment_data->>'staffing_fraction')::numeric else em.staffing_fraction end,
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
  'staffing_position_id',em.staffing_position_id,'staffing_fraction',em.staffing_fraction,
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
 select coalesce(jsonb_agg(field),'[]'::jsonb) into v_changed_fields
 from jsonb_object_keys(v_changed_new) as keys(field);
 if v_changed_new<>'{}'::jsonb then
  v_event_type:=case
   when v_old->>'status' is distinct from v_new->>'status' and v_new->>'status'='ended' then 'terminated'
   when v_old->>'company_id' is distinct from v_new->>'company_id' or v_old->>'organizational_unit_id' is distinct from v_new->>'organizational_unit_id' then 'transferred'
   when v_old->>'position_id' is distinct from v_new->>'position_id' or v_old->>'staffing_position_id' is distinct from v_new->>'staffing_position_id' then 'position_changed'
   when v_old->>'status' is distinct from v_new->>'status' then 'status_changed'
   else 'data_corrected' end;
  insert into hr.employment_events(tenant_id,employment_id,event_type,effective_date,previous_values,new_values,reason,recorded_by_user_id)
  values(p_tenant_id,p_employment_id,v_event_type,v_event_date,v_changed_old,v_changed_new,nullif(btrim(p_reason),''),p_actor_user_id);
 end if;
 return jsonb_build_object('success',true,'changed_fields',v_changed_fields,'event_type',case when v_changed_new='{}'::jsonb then null else v_event_type end);
end;
$function$
;
