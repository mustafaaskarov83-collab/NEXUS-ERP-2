
alter table hr.candidate_applications
  add column if not exists military_registration_category text not null default 'unknown',
  add column if not exists military_registration_status text not null default 'unknown';

do $$
begin
  if not exists (select 1 from pg_constraint where conname='candidate_applications_military_category_check') then
    alter table hr.candidate_applications add constraint candidate_applications_military_category_check
      check (military_registration_category in ('conscript','liable','reservist','excluded','not_applicable','needs_clarification','unknown'));
  end if;
  if not exists (select 1 from pg_constraint where conname='candidate_applications_military_status_check') then
    alter table hr.candidate_applications add constraint candidate_applications_military_status_check
      check (military_registration_status in ('registered','removed','excluded','not_registered','needs_clarification','unknown'));
  end if;
end $$;

alter table hr.candidate_application_files
  drop constraint if exists candidate_application_files_document_type_check;
alter table hr.candidate_application_files
  add constraint candidate_application_files_document_type_check
  check (document_type in ('resume','signed_application','identity_document','tax_number','education','work_experience','military_registration','other'));

alter table hr.employee_military_events
  drop constraint if exists employee_military_events_event_type_check;
alter table hr.employee_military_events
  add constraint employee_military_events_event_type_check
  check (event_type in ('profile_updated','employment_check_updated','document_uploaded'));

create table if not exists hr.employee_military_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null references hr.employees(id) on delete cascade,
  employment_id uuid references hr.employments(id) on delete set null,
  document_kind text not null default 'e_vod' check (document_kind in ('e_vod','paper_vod','other')),
  document_form text not null check (document_form in ('electronic','paper')),
  file_name text not null check (length(file_name) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png')),
  size_bytes integer not null check (size_bytes between 1 and 2097152),
  storage_path text not null unique,
  document_generated_at timestamptz,
  uploaded_by_user_id uuid not null,
  created_at timestamptz not null default now(),
  constraint employee_military_documents_tenant_fk foreign key (tenant_id) references core.tenants(id),
  constraint employee_military_documents_tenant_employee_fk foreign key (tenant_id,employee_id) references hr.employees(tenant_id,id) on delete cascade
);

create index if not exists employee_military_documents_employee_idx
  on hr.employee_military_documents(tenant_id,employee_id,created_at desc);

alter table hr.employee_military_documents enable row level security;
revoke all on hr.employee_military_documents from anon, authenticated;
grant all on hr.employee_military_documents to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('hr-military-documents','hr-military-documents',false,2097152,array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public=false,file_size_limit=2097152,allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

create or replace function public.nexus_candidate_create(
  p_tenant_id uuid,
  p_family_name text,
  p_given_name text,
  p_middle_name text,
  p_contact_email text,
  p_contact_phone text,
  p_desired_position text,
  p_message text,
  p_tracking_token_hash text,
  p_consent_version text,
  p_military_registration_category text,
  p_military_registration_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_id uuid; v_number text;
begin
  if not exists (select 1 from core.tenants t where t.id=p_tenant_id and t.status='active') then
    raise exception 'Active tenant not found' using errcode='22023';
  end if;
  if coalesce(p_military_registration_category,'unknown') not in ('conscript','liable','reservist','excluded','not_applicable','needs_clarification','unknown') then
    raise exception 'Invalid military registration category' using errcode='22023';
  end if;
  if coalesce(p_military_registration_status,'unknown') not in ('registered','removed','excluded','not_registered','needs_clarification','unknown') then
    raise exception 'Invalid military registration status' using errcode='22023';
  end if;
  insert into hr.candidate_applications(
    tenant_id,family_name,given_name,middle_name,contact_email,contact_phone,
    desired_position,message,tracking_token_hash,consent_version,consented_at,
    military_registration_category,military_registration_status
  ) values (
    p_tenant_id,left(trim(p_family_name),160),left(trim(p_given_name),160),
    nullif(left(trim(coalesce(p_middle_name,'')),160),''),
    lower(trim(p_contact_email)),nullif(left(trim(coalesce(p_contact_phone,'')),64),''),
    nullif(left(trim(coalesce(p_desired_position,'')),160),''),
    nullif(left(trim(coalesce(p_message,'')),2000),''),
    p_tracking_token_hash,p_consent_version,now(),
    coalesce(nullif(p_military_registration_category,''),'unknown'),
    coalesce(nullif(p_military_registration_status,''),'unknown')
  )
  returning id,application_number into v_id,v_number;
  return jsonb_build_object('success',true,'id',v_id,'application_number',v_number);
end;
$function$;

revoke all on function public.nexus_candidate_create(uuid,text,text,text,text,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.nexus_candidate_create(uuid,text,text,text,text,text,text,text,text,text,text,text) to service_role;

create or replace function public.nexus_candidate_add_file(
  p_tenant_id uuid,p_application_id uuid,p_file_name text,p_mime_type text,
  p_size_bytes integer,p_storage_path text,p_document_type text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_id uuid;
begin
  if p_document_type not in ('resume','signed_application','identity_document','tax_number','education','work_experience','military_registration','other') then
    raise exception 'Invalid candidate document type' using errcode='22023';
  end if;
  insert into hr.candidate_application_files(tenant_id,application_id,file_name,mime_type,size_bytes,storage_path,document_type)
  select p_tenant_id,p_application_id,left(p_file_name,255),p_mime_type,p_size_bytes,p_storage_path,p_document_type
  where exists (select 1 from hr.candidate_applications a where a.id=p_application_id and a.tenant_id=p_tenant_id)
  returning id into v_id;
  if v_id is null then raise exception 'Candidate application not found' using errcode='P0002'; end if;
  return v_id;
end;
$function$;
revoke all on function public.nexus_candidate_add_file(uuid,uuid,text,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.nexus_candidate_add_file(uuid,uuid,text,text,integer,text,text) to service_role;

create or replace function public.nexus_hr_candidate_attachment_paths(p_tenant_id uuid,p_application_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not hr.actor_has_tenant_permission(p_tenant_id,auth.uid(),'hr.employees.read') then
    raise exception 'Insufficient permission' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',f.id,'file_name',f.file_name,'document_type',f.document_type,
    'mime_type',f.mime_type,'size_bytes',f.size_bytes,'storage_path',f.storage_path
  ) order by f.created_at),'[]'::jsonb)
  into v_result
  from hr.candidate_application_files f
  where f.tenant_id=p_tenant_id and f.application_id=p_application_id
    and f.document_type <> 'military_registration';
  if not exists(select 1 from hr.candidate_applications a where a.id=p_application_id and a.tenant_id=p_tenant_id) then
    raise exception 'Candidate application not found' using errcode='P0002';
  end if;
  return jsonb_build_object('success',true,'files',v_result);
end;
$function$;
revoke all on function public.nexus_hr_candidate_attachment_paths(uuid,uuid) from public,anon,authenticated;
grant execute on function public.nexus_hr_candidate_attachment_paths(uuid,uuid) to service_role;

create or replace function public.nexus_hr_candidate_military_data(p_tenant_id uuid,p_application_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not hr.actor_has_tenant_permission(p_tenant_id,auth.uid(),'hr.military_records.read') then
    raise exception 'Insufficient permission' using errcode='42501';
  end if;
  select jsonb_build_object(
    'registration_category',a.military_registration_category,
    'registration_status',a.military_registration_status,
    'files',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',f.id,'file_name',f.file_name,'mime_type',f.mime_type,
        'size_bytes',f.size_bytes,'storage_path',f.storage_path,'created_at',f.created_at
      ) order by f.created_at desc)
      from hr.candidate_application_files f
      where f.tenant_id=p_tenant_id and f.application_id=a.id and f.document_type='military_registration'
    ),'[]'::jsonb)
  ) into v_result
  from hr.candidate_applications a
  where a.tenant_id=p_tenant_id and a.id=p_application_id;
  if v_result is null then raise exception 'Candidate application not found' using errcode='P0002'; end if;
  return v_result;
end;
$function$;
revoke all on function public.nexus_hr_candidate_military_data(uuid,uuid) from public,anon,authenticated;
grant execute on function public.nexus_hr_candidate_military_data(uuid,uuid) to service_role;

create or replace function public.nexus_hr_get_employee_military_documents(p_tenant_id uuid,p_actor_user_id uuid,p_employee_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog','core','hr','public'
as $function$
declare v_docs jsonb;
begin
  if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.military_records.read') then
    raise exception 'Insufficient permission' using errcode='42501';
  end if;
  if not exists(select 1 from hr.employees e where e.tenant_id=p_tenant_id and e.id=p_employee_id) then
    raise exception 'Employee not found' using errcode='P0002';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',d.id,'employment_id',d.employment_id,'document_kind',d.document_kind,
    'document_form',d.document_form,'file_name',d.file_name,'mime_type',d.mime_type,
    'size_bytes',d.size_bytes,'document_generated_at',d.document_generated_at,
    'created_at',d.created_at,'storage_path',d.storage_path
  ) order by d.created_at desc),'[]'::jsonb)
  into v_docs from hr.employee_military_documents d
  where d.tenant_id=p_tenant_id and d.employee_id=p_employee_id;
  return jsonb_build_object('success',true,'documents',v_docs);
end;
$function$;

create or replace function public.nexus_hr_add_employee_military_document(
  p_tenant_id uuid,p_actor_user_id uuid,p_employee_id uuid,p_employment_id uuid,
  p_document_kind text,p_document_form text,p_file_name text,p_mime_type text,
  p_size_bytes integer,p_storage_path text,p_document_generated_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog','core','hr','public'
as $function$
declare v_id uuid;
begin
  if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.military_records.manage') then
    raise exception 'Insufficient permission' using errcode='42501';
  end if;
  if not exists(select 1 from hr.employees e where e.tenant_id=p_tenant_id and e.id=p_employee_id) then
    raise exception 'Employee not found' using errcode='P0002';
  end if;
  if p_employment_id is not null and not exists(
    select 1 from hr.employments em where em.tenant_id=p_tenant_id and em.id=p_employment_id and em.employee_id=p_employee_id
  ) then
    raise exception 'Employment does not belong to employee' using errcode='22023';
  end if;
  if p_document_kind not in ('e_vod','paper_vod','other') or p_document_form not in ('electronic','paper')
    or p_mime_type not in ('application/pdf','image/jpeg','image/png')
    or p_size_bytes not between 1 and 2097152 then
    raise exception 'Invalid military document metadata' using errcode='22023';
  end if;
  insert into hr.employee_military_documents(
    tenant_id,employee_id,employment_id,document_kind,document_form,file_name,mime_type,
    size_bytes,storage_path,document_generated_at,uploaded_by_user_id
  ) values (
    p_tenant_id,p_employee_id,p_employment_id,p_document_kind,p_document_form,
    left(p_file_name,255),p_mime_type,p_size_bytes,p_storage_path,p_document_generated_at,p_actor_user_id
  ) returning id into v_id;
  insert into hr.employee_military_events(
    tenant_id,employee_id,employment_id,event_type,previous_values,new_values,reason,changed_by_user_id
  ) values (
    p_tenant_id,p_employee_id,p_employment_id,'document_uploaded','{}'::jsonb,
    jsonb_build_object('document_id',v_id,'file_name',left(p_file_name,255),'document_kind',p_document_kind),
    'Завантажено документ військового обліку',p_actor_user_id
  );
  return jsonb_build_object('success',true,'document_id',v_id);
end;
$function$;

revoke all on function public.nexus_hr_get_employee_military_documents(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.nexus_hr_get_employee_military_documents(uuid,uuid,uuid) to service_role;
revoke all on function public.nexus_hr_add_employee_military_document(uuid,uuid,uuid,uuid,text,text,text,text,integer,text,timestamptz) from public,anon,authenticated;
grant execute on function public.nexus_hr_add_employee_military_document(uuid,uuid,uuid,uuid,text,text,text,text,integer,text,timestamptz) to service_role;

revoke all on hr.employee_military_profiles,hr.employee_military_events,hr.employment_military_checks from anon,authenticated;
