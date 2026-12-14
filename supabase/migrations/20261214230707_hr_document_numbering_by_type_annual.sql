ALTER TABLE docs.document_number_counters DROP CONSTRAINT IF EXISTS document_number_counters_category_check;
ALTER TABLE docs.document_number_counters ADD CONSTRAINT document_number_counters_category_check CHECK (category IN ('hr','hiring_order','employment_contract','counterparty','internal','project','general'));
CREATE UNIQUE INDEX IF NOT EXISTS docs_documents_scoped_type_year_number_uq ON docs.documents(tenant_id,company_id,document_type_id,(extract(year from issue_date)::integer),document_number) WHERE issue_date IS NOT NULL AND document_number IS NOT NULL;
CREATE OR REPLACE FUNCTION docs.next_document_number(p_tenant_id uuid, p_company_id uuid, p_category text, p_document_date date)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'docs'
AS $function$
DECLARE
  v_prefix text;
  v_year integer := extract(year from coalesce(p_document_date, current_date))::integer;
  v_company_scope uuid := coalesce(p_company_id, '00000000-0000-0000-0000-000000000000'::uuid);
  v_next bigint;
BEGIN
  v_prefix := CASE p_category WHEN 'hr' THEN 'HR' WHEN 'hiring_order' THEN 'к' WHEN 'employment_contract' THEN 'ТД' WHEN 'counterparty' THEN 'CTR'
    WHEN 'internal' THEN 'INT' WHEN 'project' THEN 'PRJ' WHEN 'general' THEN 'GEN' END;
  IF p_tenant_id IS NULL OR v_prefix IS NULL THEN
    RAISE EXCEPTION 'Невозможно присвоить номер документу: неизвестная категория.' USING errcode='22023';
  END IF;
  INSERT INTO docs.document_number_counters(tenant_id,company_scope,category,number_year,last_number)
  VALUES (p_tenant_id,v_company_scope,p_category,v_year,1)
  ON CONFLICT (tenant_id,company_scope,category,number_year)
  DO UPDATE SET last_number=docs.document_number_counters.last_number+1
  RETURNING last_number INTO v_next;
  IF p_category IN ('hiring_order','employment_contract') THEN RETURN v_next::text || '-' || v_prefix; END IF;
  RETURN v_prefix || '-' || v_year::text || '-' || lpad(v_next::text,6,'0');
END;
$function$
;
CREATE OR REPLACE FUNCTION docs.api_create_document(p_tenant_id uuid, p_actor_user_id uuid, p_company_id uuid, p_type_code text, p_title text, p_employee_id uuid DEFAULT NULL::uuid, p_employment_id uuid DEFAULT NULL::uuid, p_document_number text DEFAULT NULL::text, p_issue_date date DEFAULT NULL::date, p_effective_date date DEFAULT NULL::date, p_expiry_date date DEFAULT NULL::date, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core', 'hr', 'docs'
AS $function$
DECLARE v_type docs.document_types%rowtype; v_document_id uuid; v_document_number text;
BEGIN
 IF nullif(btrim(p_title),'') IS NULL OR p_metadata IS NULL OR jsonb_typeof(p_metadata)<>'object' THEN
  RAISE EXCEPTION 'Укажите название документа и корректные дополнительные данные.' USING errcode='22023';
 END IF;
 SELECT * INTO v_type FROM docs.document_types WHERE code=p_type_code AND status='active'
  AND (tenant_id IS NULL OR tenant_id=p_tenant_id) ORDER BY tenant_id NULLS FIRST LIMIT 1;
 IF v_type.id IS NULL THEN RAISE EXCEPTION 'Тип документа не найден или отключён.' USING errcode='22023'; END IF;
 IF v_type.requires_employee AND p_employee_id IS NULL THEN
  RAISE EXCEPTION 'Для этого типа документа необходимо выбрать сотрудника.' USING errcode='22023';
 END IF;
 IF NOT docs.actor_can_access_document(p_tenant_id,p_actor_user_id,p_company_id,p_employee_id,v_type.category,'create') THEN
  RAISE EXCEPTION 'Недостаточно прав для создания этого документа в выбранной компании.' USING errcode='42501';
 END IF;
 IF p_employment_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM hr.employments em WHERE em.tenant_id=p_tenant_id AND em.id=p_employment_id
   AND em.employee_id=p_employee_id AND em.company_id=p_company_id
 ) THEN RAISE EXCEPTION 'Трудовые отношения не соответствуют выбранному сотруднику и компании.' USING errcode='22023'; END IF;
 v_document_number := docs.next_document_number(p_tenant_id,p_company_id,CASE WHEN v_type.code IN ('hiring_order','employment_contract') THEN v_type.code ELSE v_type.category END,coalesce(p_issue_date,current_date));
 INSERT INTO docs.documents(tenant_id,company_id,document_type_id,employee_id,employment_id,title,document_number,status,
  issue_date,effective_date,expiry_date,metadata,created_by_user_id,updated_by_user_id)
 VALUES (p_tenant_id,p_company_id,v_type.id,p_employee_id,p_employment_id,btrim(p_title),v_document_number,'draft',
  p_issue_date,p_effective_date,p_expiry_date,p_metadata,p_actor_user_id,p_actor_user_id)
 RETURNING id INTO v_document_id;
 IF p_employee_id IS NOT NULL THEN
  INSERT INTO docs.document_links(tenant_id,document_id,entity_type,entity_id,link_role,created_by_user_id)
  VALUES(p_tenant_id,v_document_id,'employee',p_employee_id,'subject',p_actor_user_id) ON CONFLICT DO NOTHING;
 END IF;
 IF p_employment_id IS NOT NULL THEN
  INSERT INTO docs.document_links(tenant_id,document_id,entity_type,entity_id,link_role,created_by_user_id)
  VALUES(p_tenant_id,v_document_id,'employment',p_employment_id,'subject',p_actor_user_id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN jsonb_build_object('success',true,'document_id',v_document_id,'document_number',v_document_number);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.nexus_hr_create_employee_onboarding(p_tenant_id uuid, p_actor_user_id uuid, p_family_name text, p_given_name text, p_middle_name text, p_company_id uuid, p_start_date date, p_employment_type text, p_birth_date date DEFAULT NULL::date, p_tax_id text DEFAULT NULL::text, p_id_document_type text DEFAULT NULL::text, p_id_document_series text DEFAULT NULL::text, p_id_document_number text DEFAULT NULL::text, p_id_document_issuer text DEFAULT NULL::text, p_id_document_issue_date date DEFAULT NULL::date, p_phone_primary text DEFAULT NULL::text, p_phone_additional text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_registration_address text DEFAULT NULL::text, p_actual_address text DEFAULT NULL::text, p_gender text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_hiring_order_number text DEFAULT NULL::text, p_hiring_order_date date DEFAULT NULL::date, p_contract_number text DEFAULT NULL::text, p_contract_date date DEFAULT NULL::date, p_contract_end_date date DEFAULT NULL::date, p_work_schedule text DEFAULT NULL::text, p_organizational_unit_id uuid DEFAULT NULL::uuid, p_position_id uuid DEFAULT NULL::uuid, p_staffing_position_id uuid DEFAULT NULL::uuid, p_staffing_fraction numeric DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core', 'parties', 'hr', 'public'
AS $function$
declare
  v_result jsonb;
  v_employee_id uuid;
  v_employment_id uuid;
  v_staffing_company uuid;
  v_staffing_position uuid;
  v_department uuid;
  v_subdivision uuid;
  v_approved_units numeric;
  v_org_unit uuid;
  v_contract_registry jsonb;
  v_order_registry jsonb;
  v_contract_number text;
  v_order_number text;
  v_contract_date date := coalesce(p_contract_date,current_date);
  v_order_date date := coalesce(p_hiring_order_date,current_date);
begin
  if p_contract_end_date is not null and p_contract_end_date < coalesce(p_contract_date,current_date) then
    raise exception 'Contract end date cannot precede contract date' using errcode='22023';
  end if;

  if p_staffing_position_id is not null then
    if p_organizational_unit_id is null or p_position_id is null then
      raise exception 'Choose a staffing position, department and position together' using errcode='22023';
    end if;
    if p_staffing_fraction is null or p_staffing_fraction < 0.25 or p_staffing_fraction > 1
       or p_staffing_fraction * 4 <> trunc(p_staffing_fraction * 4) then
      raise exception 'Staffing fraction must be 0.25, 0.5, 0.75 or 1.0' using errcode='22023';
    end if;

    select sp.company_id, sp.position_id, sp.department_unit_id, sp.subdivision_unit_id, sp.approved_units
      into v_staffing_company, v_staffing_position, v_department, v_subdivision, v_approved_units
    from hr.staffing_positions sp
    where sp.tenant_id=p_tenant_id and sp.id=p_staffing_position_id and sp.status='active'
    for update;

    if not found then
      raise exception 'Selected staffing position is not active or does not exist' using errcode='22023';
    end if;

    v_org_unit := coalesce(v_subdivision, v_department);
    if p_company_id is distinct from v_staffing_company
       or p_position_id is distinct from v_staffing_position
       or p_organizational_unit_id is distinct from v_org_unit then
      raise exception 'Company, department and position must match the selected staffing position' using errcode='23514';
    end if;

    if not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage',p_company_id,p_organizational_unit_id) then
      raise exception 'Insufficient permission to create employment in this company scope' using errcode='42501';
    end if;
  elsif p_organizational_unit_id is not null or p_position_id is not null then
    raise exception 'Department and position must be selected through an approved staffing position' using errcode='22023';
  end if;

  v_result := public.nexus_hr_create_employee_onboarding_base(
    p_tenant_id,p_actor_user_id,p_family_name,p_given_name,p_middle_name,p_company_id,p_start_date,p_employment_type,
    p_birth_date,p_tax_id,p_id_document_type,p_id_document_series,p_id_document_number,p_id_document_issuer,
    p_id_document_issue_date,p_phone_primary,p_phone_additional,p_email,p_registration_address,p_actual_address,
    p_gender,p_notes,null,p_hiring_order_date,null,p_contract_date,
    p_contract_end_date,p_work_schedule
  );

  if coalesce((v_result->>'success')::boolean,false) is not true then
    raise exception 'Employee onboarding failed' using errcode='22000';
  end if;

  v_employee_id := (v_result->>'employee_id')::uuid;
  v_employment_id := (v_result->>'employment_id')::uuid;

  v_contract_registry := docs.api_create_document(
    p_tenant_id,p_actor_user_id,p_company_id,'employment_contract','Трудовой договор',
    v_employee_id,v_employment_id,null,v_contract_date,p_start_date,p_contract_end_date,
    jsonb_build_object('source','hr_onboarding','employment_type',p_employment_type,
      'contract_date',v_contract_date,'contract_end_date',p_contract_end_date,'work_schedule',nullif(btrim(p_work_schedule),''))
  );
  v_contract_number := v_contract_registry->>'document_number';

  v_order_registry := docs.api_create_document(
    p_tenant_id,p_actor_user_id,p_company_id,'hiring_order','Приказ о приёме на работу',
    v_employee_id,v_employment_id,null,v_order_date,p_start_date,null,
    jsonb_build_object('source','hr_onboarding','order_date',v_order_date,'effective_date',p_start_date,
      'employment_contract_number',v_contract_number)
  );
  v_order_number := v_order_registry->>'document_number';

  update hr.employments
     set hiring_order_number=v_order_number,hiring_order_date=v_order_date,
         employment_contract_number=v_contract_number,employment_contract_date=v_contract_date,
         employment_contract_end_date=p_contract_end_date,updated_at=now()
   where tenant_id=p_tenant_id and id=v_employment_id and employee_id=v_employee_id;

  update hr.employment_events
     set new_values=coalesce(new_values,'{}'::jsonb) || jsonb_build_object(
       'hiring_order_number',v_order_number,'hiring_order_date',v_order_date,
       'employment_contract_number',v_contract_number,'employment_contract_date',v_contract_date,
       'employment_contract_end_date',p_contract_end_date)
   where tenant_id=p_tenant_id and employment_id=v_employment_id
     and event_type='hired' and effective_date=p_start_date;

  if p_staffing_position_id is not null then

    update hr.employments
       set organizational_unit_id=p_organizational_unit_id,
           position_id=p_position_id,
           staffing_position_id=p_staffing_position_id,
           staffing_fraction=p_staffing_fraction,
           updated_at=now()
     where tenant_id=p_tenant_id and id=v_employment_id and employee_id=v_employee_id;

    update hr.employment_events
       set new_values=coalesce(new_values,'{}'::jsonb) || jsonb_build_object(
         'organizational_unit_id',p_organizational_unit_id,
         'position_id',p_position_id,
         'staffing_position_id',p_staffing_position_id,
         'staffing_fraction',p_staffing_fraction
       )
     where tenant_id=p_tenant_id and employment_id=v_employment_id
       and event_type='hired' and effective_date=p_start_date;
  end if;

  return v_result || jsonb_build_object('hiring_order_number',v_order_number,'employment_contract_number',v_contract_number);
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
  'employment_type','status','start_date','end_date','hiring_order_date','employment_contract_date','employment_contract_end_date',
  'work_schedule','salary_amount','salary_currency'
 ];
 v_event_type text; v_event_date date:=coalesce(p_effective_date,current_date);
 v_staffing_company uuid; v_staffing_position uuid; v_staffing_department uuid; v_staffing_subdivision uuid;
begin
 if p_employment_data is null or jsonb_typeof(p_employment_data)<>'object' then
  raise exception 'Employment data object is required' using errcode='22023';
 end if;
 if nullif(btrim(p_reason),'') is null then raise exception 'A reason is required for employment changes' using errcode='22023'; end if;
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
REVOKE ALL ON FUNCTION docs.next_document_number(uuid,uuid,text,date) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION docs.api_create_document(uuid,uuid,uuid,text,text,uuid,uuid,text,date,date,date,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.nexus_hr_create_employee_onboarding(uuid,uuid,text,text,text,uuid,date,text,date,text,text,text,text,text,date,text,text,text,text,text,text,text,text,date,text,date,date,text,uuid,uuid,uuid,numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.nexus_hr_update_employment(uuid,uuid,uuid,jsonb,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nexus_hr_create_employee_onboarding(uuid,uuid,text,text,text,uuid,date,text,date,text,text,text,text,text,date,text,text,text,text,text,text,text,text,date,text,date,date,text,uuid,uuid,uuid,numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.nexus_hr_update_employment(uuid,uuid,uuid,jsonb,date,text) TO service_role;