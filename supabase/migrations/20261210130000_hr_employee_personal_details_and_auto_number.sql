-- HR employee personal details and automatic group-wide employee numbering.
-- Additive migration: existing records and relationships are preserved.

alter table parties.persons
  add column if not exists birth_date date,
  add column if not exists tax_id text,
  add column if not exists id_document_type text,
  add column if not exists id_document_series text,
  add column if not exists id_document_number text,
  add column if not exists id_document_issuer text,
  add column if not exists id_document_issue_date date,
  add column if not exists phone_primary text,
  add column if not exists phone_additional text,
  add column if not exists email text,
  add column if not exists registration_address text,
  add column if not exists actual_address text,
  add column if not exists gender text,
  add column if not exists photo_storage_path text;

create sequence if not exists hr.employee_number_seq
  as bigint
  start with 1
  increment by 1
  no minvalue
  no maxvalue
  cache 1;

create or replace function hr.assign_employee_number()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, hr
as $function$
begin
  if nullif(btrim(new.employee_number), '') is null then
    new.employee_number := 'NEX-' || lpad(nextval('hr.employee_number_seq')::text, 6, '0');
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_assign_employee_number on hr.employees;
create trigger trg_assign_employee_number
before insert on hr.employees
for each row execute function hr.assign_employee_number();

revoke all on function hr.assign_employee_number() from public, anon, authenticated;

create or replace function public.nexus_hr_create_employee_with_details(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_family_name text,
  p_given_name text,
  p_middle_name text,
  p_company_id uuid,
  p_start_date date,
  p_employment_type text,
  p_birth_date date default null,
  p_tax_id text default null,
  p_id_document_type text default null,
  p_id_document_series text default null,
  p_id_document_number text default null,
  p_id_document_issuer text default null,
  p_id_document_issue_date date default null,
  p_phone_primary text default null,
  p_phone_additional text default null,
  p_email text default null,
  p_registration_address text default null,
  p_actual_address text default null,
  p_gender text default null,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, core, parties, hr, public
as $function$
declare
  v_result jsonb;
  v_employee_id uuid;
  v_party_id uuid;
  v_employee_number text;
begin
  -- The existing creation routine validates actor membership, permissions,
  -- company scope, and creates the employee/employment/history atomically.
  v_result := public.nexus_hr_create_employee(
    p_tenant_id,
    p_actor_user_id,
    p_family_name,
    p_given_name,
    p_middle_name,
    null,
    p_company_id,
    p_start_date,
    null,
    null,
    p_employment_type
  );

  if coalesce((v_result->>'success')::boolean, false) is not true then
    raise exception 'Employee creation failed' using errcode = '22000';
  end if;

  v_employee_id := (v_result->>'employee_id')::uuid;
  v_party_id := (v_result->>'person_party_id')::uuid;

  update parties.persons
  set birth_date = p_birth_date,
      tax_id = nullif(btrim(p_tax_id), ''),
      id_document_type = nullif(btrim(p_id_document_type), ''),
      id_document_series = nullif(btrim(p_id_document_series), ''),
      id_document_number = nullif(btrim(p_id_document_number), ''),
      id_document_issuer = nullif(btrim(p_id_document_issuer), ''),
      id_document_issue_date = p_id_document_issue_date,
      phone_primary = nullif(btrim(p_phone_primary), ''),
      phone_additional = nullif(btrim(p_phone_additional), ''),
      email = nullif(btrim(p_email), ''),
      registration_address = nullif(btrim(p_registration_address), ''),
      actual_address = nullif(btrim(p_actual_address), ''),
      gender = nullif(btrim(p_gender), '')
  where tenant_id = p_tenant_id and party_id = v_party_id;

  update hr.employees
  set notes = nullif(btrim(p_notes), ''),
      updated_at = now()
  where tenant_id = p_tenant_id and id = v_employee_id;

  select employee_number into v_employee_number
  from hr.employees
  where tenant_id = p_tenant_id and id = v_employee_id;

  return v_result || jsonb_build_object('employee_number', v_employee_number);
end;
$function$;

revoke all on function public.nexus_hr_create_employee_with_details(
  uuid,uuid,text,text,text,uuid,date,text,date,text,text,text,text,text,date,text,text,text,text,text,text,text
) from public, anon, authenticated;

grant execute on function public.nexus_hr_create_employee_with_details(
  uuid,uuid,text,text,text,uuid,date,text,date,text,text,text,text,text,date,text,text,text,text,text,text,text
) to service_role;
