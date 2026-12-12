
alter table hr.candidate_applications
  add column if not exists linked_employee_id uuid references hr.employees(id),
  add column if not exists converted_at timestamptz,
  add column if not exists converted_by_user_id uuid references auth.users(id);

create unique index if not exists candidate_applications_linked_employee_uq
  on hr.candidate_applications(tenant_id, linked_employee_id)
  where linked_employee_id is not null;

create or replace function public.nexus_hr_candidate_list(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not hr.actor_has_tenant_permission(
    p_tenant_id, auth.uid(), 'hr.employees.read'
  ) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'success', true,
    'applications', coalesce(jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'application_number', a.application_number,
        'family_name', a.family_name,
        'given_name', a.given_name,
        'middle_name', a.middle_name,
        'contact_email', a.contact_email,
        'contact_phone', a.contact_phone,
        'desired_position', a.desired_position,
        'message', a.message,
        'status', a.status,
        'public_status_message', a.public_status_message,
        'internal_note', a.internal_note,
        'submitted_at', a.submitted_at,
        'updated_at', a.updated_at,
        'attachment_count', (select count(*) from hr.candidate_application_files f where f.application_id = a.id),
        'linked_employee_id', a.linked_employee_id,
        'converted_at', a.converted_at
      ) order by a.submitted_at desc
    ), '[]'::jsonb)
  ) into v_result
  from hr.candidate_applications a
  where a.tenant_id = p_tenant_id;

  return v_result;
end;
$function$;

create or replace function public.nexus_hr_create_employee_from_candidate(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_application_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_application hr.candidate_applications%rowtype;
  v_result jsonb;
  v_employee_id uuid;
  v_military_transferred boolean := false;
begin
  if p_actor_user_id is null or not hr.actor_has_tenant_permission(
    p_tenant_id, p_actor_user_id, 'hr.employees.update'
  ) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Employee data is required' using errcode = '22023';
  end if;

  select * into v_application
  from hr.candidate_applications
  where tenant_id = p_tenant_id and id = p_application_id
  for update;

  if not found then
    raise exception 'Candidate application not found' using errcode = 'P0002';
  end if;
  if v_application.status <> 'approved' then
    raise exception 'Only approved applications can be converted' using errcode = '22023';
  end if;
  if v_application.linked_employee_id is not null then
    raise exception 'This candidate application has already been converted' using errcode = '23505';
  end if;

  v_result := public.nexus_hr_create_employee_onboarding(
    p_tenant_id,
    p_actor_user_id,
    coalesce(nullif(btrim(p_payload->>'family_name'),''),v_application.family_name),
    coalesce(nullif(btrim(p_payload->>'given_name'),''),v_application.given_name),
    coalesce(nullif(btrim(p_payload->>'middle_name'),''),v_application.middle_name),
    (p_payload->>'company_id')::uuid,
    (p_payload->>'start_date')::date,
    coalesce(nullif(p_payload->>'employment_type',''),'primary'),
    nullif(p_payload->>'birth_date','')::date,
    nullif(p_payload->>'tax_id',''),
    nullif(p_payload->>'id_document_type',''),
    nullif(p_payload->>'id_document_series',''),
    nullif(p_payload->>'id_document_number',''),
    nullif(p_payload->>'id_document_issuer',''),
    nullif(p_payload->>'id_document_issue_date','')::date,
    nullif(p_payload->>'phone_primary',''),
    nullif(p_payload->>'phone_additional',''),
    coalesce(nullif(p_payload->>'email',''),v_application.contact_email),
    nullif(p_payload->>'registration_address',''),
    nullif(p_payload->>'actual_address',''),
    nullif(p_payload->>'gender',''),
    concat_ws(E'\n',
      nullif(p_payload->>'notes',''),
      'Источник: заявка кандидата ' || v_application.application_number
    ),
    nullif(p_payload->>'hiring_order_number',''),
    nullif(p_payload->>'hiring_order_date','')::date,
    nullif(p_payload->>'employment_contract_number',''),
    nullif(p_payload->>'employment_contract_date','')::date,
    nullif(p_payload->>'employment_contract_end_date','')::date,
    nullif(p_payload->>'work_schedule',''),
    nullif(p_payload->>'organizational_unit_id','')::uuid,
    nullif(p_payload->>'position_id','')::uuid,
    nullif(p_payload->>'staffing_position_id','')::uuid,
    coalesce(nullif(p_payload->>'staffing_fraction','')::numeric,1)
  );

  if coalesce((v_result->>'success')::boolean,false) is not true then
    raise exception 'Employee onboarding failed' using errcode = '22000';
  end if;
  v_employee_id := (v_result->>'employee_id')::uuid;

  if hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.military_records.manage') then
    perform public.nexus_hr_save_employee_military_profile(
      p_tenant_id,
      p_actor_user_id,
      v_employee_id,
      jsonb_build_object(
        'registration_category',v_application.military_registration_category,
        'registration_status',v_application.military_registration_status
      ),
      'Первичный перенос из заявки кандидата ' || v_application.application_number
    );
    v_military_transferred := true;
  end if;

  update hr.candidate_applications
  set linked_employee_id = v_employee_id,
      converted_at = now(),
      converted_by_user_id = p_actor_user_id,
      updated_at = now()
  where tenant_id = p_tenant_id and id = p_application_id;

  return v_result || jsonb_build_object(
    'candidate_application_id',p_application_id,
    'candidate_application_number',v_application.application_number,
    'already_converted',false,
    'military_profile_transferred',v_military_transferred
  );
end;
$function$;

revoke all on function public.nexus_hr_create_employee_from_candidate(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.nexus_hr_create_employee_from_candidate(uuid,uuid,uuid,jsonb) to service_role;
