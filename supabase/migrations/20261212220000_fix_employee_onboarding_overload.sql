-- Resolve the overloaded onboarding RPC ambiguity without changing its public API.
ALTER FUNCTION public.nexus_hr_create_employee_onboarding(
  uuid, uuid, text, text, text, uuid, date, text,
  date, text, text, text, text, text, date,
  text, text, text, text, text, text, text,
  text, date, text, date, date, text
) RENAME TO nexus_hr_create_employee_onboarding_base;

REVOKE ALL ON FUNCTION public.nexus_hr_create_employee_onboarding_base(
  uuid, uuid, text, text, text, uuid, date, text,
  date, text, text, text, text, text, date,
  text, text, text, text, text, text, text,
  text, date, text, date, date, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nexus_hr_create_employee_onboarding_base(
  uuid, uuid, text, text, text, uuid, date, text,
  date, text, text, text, text, text, date,
  text, text, text, text, text, text, text,
  text, date, text, date, date, text
) TO service_role;

CREATE OR REPLACE FUNCTION public.nexus_hr_create_employee_onboarding(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_family_name text,
  p_given_name text,
  p_middle_name text,
  p_company_id uuid,
  p_start_date date,
  p_employment_type text,
  p_birth_date date DEFAULT NULL,
  p_tax_id text DEFAULT NULL,
  p_id_document_type text DEFAULT NULL,
  p_id_document_series text DEFAULT NULL,
  p_id_document_number text DEFAULT NULL,
  p_id_document_issuer text DEFAULT NULL,
  p_id_document_issue_date date DEFAULT NULL,
  p_phone_primary text DEFAULT NULL,
  p_phone_additional text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_registration_address text DEFAULT NULL,
  p_actual_address text DEFAULT NULL,
  p_gender text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_hiring_order_number text DEFAULT NULL,
  p_hiring_order_date date DEFAULT NULL,
  p_contract_number text DEFAULT NULL,
  p_contract_date date DEFAULT NULL,
  p_contract_end_date date DEFAULT NULL,
  p_work_schedule text DEFAULT NULL,
  p_organizational_unit_id uuid DEFAULT NULL,
  p_position_id uuid DEFAULT NULL,
  p_staffing_position_id uuid DEFAULT NULL,
  p_staffing_fraction numeric DEFAULT 1
)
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
begin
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
    p_gender,p_notes,p_hiring_order_number,p_hiring_order_date,p_contract_number,p_contract_date,
    p_contract_end_date,p_work_schedule
  );

  if coalesce((v_result->>'success')::boolean,false) is not true then
    raise exception 'Employee onboarding failed' using errcode='22000';
  end if;

  if p_staffing_position_id is not null then
    v_employee_id := (v_result->>'employee_id')::uuid;
    v_employment_id := (v_result->>'employment_id')::uuid;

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

  return v_result;
end;
$function$;
