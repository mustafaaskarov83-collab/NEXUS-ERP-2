-- Validate HR document dates against the Ukrainian calendar date, not the database session timezone.
CREATE OR REPLACE FUNCTION public.nexus_hr_create_employee_onboarding_base(p_tenant_id uuid, p_actor_user_id uuid, p_family_name text, p_given_name text, p_middle_name text, p_company_id uuid, p_start_date date, p_employment_type text, p_birth_date date DEFAULT NULL::date, p_tax_id text DEFAULT NULL::text, p_id_document_type text DEFAULT NULL::text, p_id_document_series text DEFAULT NULL::text, p_id_document_number text DEFAULT NULL::text, p_id_document_issuer text DEFAULT NULL::text, p_id_document_issue_date date DEFAULT NULL::date, p_phone_primary text DEFAULT NULL::text, p_phone_additional text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_registration_address text DEFAULT NULL::text, p_actual_address text DEFAULT NULL::text, p_gender text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_hiring_order_number text DEFAULT NULL::text, p_hiring_order_date date DEFAULT NULL::date, p_contract_number text DEFAULT NULL::text, p_contract_date date DEFAULT NULL::date, p_contract_end_date date DEFAULT NULL::date, p_work_schedule text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core', 'parties', 'hr', 'docs', 'public'
AS $function$
declare
 v_result jsonb; v_employee_id uuid; v_party_id uuid; v_employment_id uuid;
 v_employee_number text;
 v_hiring_order_number text := nullif(btrim(p_hiring_order_number),'');
 v_contract_number text := nullif(btrim(p_contract_number),'');
 v_work_schedule text := nullif(btrim(p_work_schedule),'');
 v_new_values jsonb;
 v_registry_result jsonb;
begin
 if p_hiring_order_date is not null and p_hiring_order_date > (now() at time zone 'Europe/Kyiv')::date then
   raise exception 'Hiring order date cannot be in the future' using errcode='22023';
 end if;
 if p_contract_date is not null and p_contract_date > (now() at time zone 'Europe/Kyiv')::date then
   raise exception 'Contract date cannot be in the future' using errcode='22023';
 end if;
 if p_contract_end_date is not null and p_contract_date is not null and p_contract_end_date < p_contract_date then
   raise exception 'Contract end date cannot precede contract date' using errcode='22023';
 end if;
 v_result := public.nexus_hr_create_employee(
   p_tenant_id,p_actor_user_id,p_family_name,p_given_name,p_middle_name,
   null,p_company_id,p_start_date,null,null,p_employment_type
 );
 if coalesce((v_result->>'success')::boolean,false) is not true then
   raise exception 'Employee creation failed' using errcode='22000';
 end if;
 v_employee_id := (v_result->>'employee_id')::uuid;
 v_party_id := (v_result->>'person_party_id')::uuid;
 v_employment_id := (v_result->>'employment_id')::uuid;

 update parties.persons
 set birth_date=p_birth_date,tax_id=nullif(btrim(p_tax_id),''),id_document_type=nullif(btrim(p_id_document_type),''),
     id_document_series=nullif(btrim(p_id_document_series),''),id_document_number=nullif(btrim(p_id_document_number),''),
     id_document_issuer=nullif(btrim(p_id_document_issuer),''),id_document_issue_date=p_id_document_issue_date,
     phone_primary=nullif(btrim(p_phone_primary),''),phone_additional=nullif(btrim(p_phone_additional),''),
     email=nullif(btrim(p_email),''),registration_address=nullif(btrim(p_registration_address),''),
     actual_address=nullif(btrim(p_actual_address),''),gender=nullif(btrim(p_gender),'')
 where tenant_id=p_tenant_id and party_id=v_party_id;

 update hr.employees set notes=nullif(btrim(p_notes),''),updated_at=now()
 where tenant_id=p_tenant_id and id=v_employee_id;

 update hr.employments
 set hiring_order_number=v_hiring_order_number,hiring_order_date=p_hiring_order_date,
     employment_contract_number=v_contract_number,employment_contract_date=p_contract_date,
     employment_contract_end_date=p_contract_end_date,work_schedule=v_work_schedule,updated_at=now()
 where tenant_id=p_tenant_id and id=v_employment_id;

 v_new_values := jsonb_build_object('hiring_order_number',v_hiring_order_number,
   'hiring_order_date',p_hiring_order_date,'employment_contract_number',v_contract_number,
   'employment_contract_date',p_contract_date,'employment_contract_end_date',p_contract_end_date,
   'work_schedule',v_work_schedule);
 update hr.employment_events
 set new_values=coalesce(new_values,'{}'::jsonb)||v_new_values,reason='Первичное оформление сотрудника'
 where tenant_id=p_tenant_id and employment_id=v_employment_id
   and event_type='hired' and effective_date=p_start_date;

 -- Register contract and hiring order as metadata records linked to employee and employment.
 if v_contract_number is not null then
   v_registry_result := docs.api_create_document(p_tenant_id,p_actor_user_id,p_company_id,
     'employment_contract','Трудовой договор № '||v_contract_number,v_employee_id,v_employment_id,
     v_contract_number,p_contract_date,p_start_date,p_contract_end_date,
     jsonb_build_object('source','hr_onboarding','employment_type',p_employment_type,
       'contract_number',v_contract_number,'contract_date',p_contract_date,
       'contract_end_date',p_contract_end_date,'work_schedule',v_work_schedule));
 end if;
 if v_hiring_order_number is not null then
   v_registry_result := docs.api_create_document(p_tenant_id,p_actor_user_id,p_company_id,
     'hiring_order','Приказ о приёме на работу № '||v_hiring_order_number,v_employee_id,v_employment_id,
     v_hiring_order_number,p_hiring_order_date,p_start_date,null,
     jsonb_build_object('source','hr_onboarding','order_number',v_hiring_order_number,
       'order_date',p_hiring_order_date,'effective_date',p_start_date,
       'employment_contract_number',v_contract_number));
 end if;

 select employee_number into v_employee_number from hr.employees
 where tenant_id=p_tenant_id and id=v_employee_id;
 return v_result||jsonb_build_object('employee_number',v_employee_number);
end;
$function$;
