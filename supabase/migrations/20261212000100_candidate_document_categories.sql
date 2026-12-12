-- Categorize candidate portal attachments so HR can identify each submitted document.
alter table hr.candidate_application_files
  add column if not exists document_type text not null default 'other';

alter table hr.candidate_application_files
  drop constraint if exists candidate_application_files_document_type_check;

alter table hr.candidate_application_files
  add constraint candidate_application_files_document_type_check
  check (document_type in ('resume','signed_application','identity_document','tax_number','education','work_experience','other'));

create or replace function public.nexus_candidate_add_file(
  p_tenant_id uuid,
  p_application_id uuid,
  p_file_name text,
  p_mime_type text,
  p_size_bytes integer,
  p_storage_path text,
  p_document_type text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare v_id uuid;
begin
  if p_document_type not in ('resume','signed_application','identity_document','tax_number','education','work_experience','other') then
    raise exception 'Invalid candidate document type' using errcode='22023';
  end if;
  insert into hr.candidate_application_files(tenant_id,application_id,file_name,mime_type,size_bytes,storage_path,document_type)
  select p_tenant_id,p_application_id,left(p_file_name,255),p_mime_type,p_size_bytes,p_storage_path,p_document_type
  where exists (
    select 1 from hr.candidate_applications a
    where a.id=p_application_id and a.tenant_id=p_tenant_id
  )
  returning id into v_id;
  if v_id is null then raise exception 'Candidate application not found' using errcode='P0002'; end if;
  return v_id;
end;
$function$;

revoke all on function public.nexus_candidate_add_file(uuid,uuid,text,text,integer,text) from public, anon, authenticated;
revoke all on function public.nexus_candidate_add_file(uuid,uuid,text,text,integer,text,text) from public, anon, authenticated;
grant execute on function public.nexus_candidate_add_file(uuid,uuid,text,text,integer,text) to service_role;
grant execute on function public.nexus_candidate_add_file(uuid,uuid,text,text,integer,text,text) to service_role;

create or replace function public.nexus_hr_candidate_attachment_paths(p_tenant_id uuid, p_application_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not hr.actor_has_tenant_permission(
    p_tenant_id, auth.uid(), 'hr.employees.read'
  ) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id,
    'file_name', f.file_name,
    'document_type', f.document_type,
    'mime_type', f.mime_type,
    'size_bytes', f.size_bytes,
    'storage_path', f.storage_path
  ) order by f.created_at), '[]'::jsonb)
  into v_result
  from hr.candidate_application_files f
  where f.tenant_id = p_tenant_id and f.application_id = p_application_id;

  if not exists (select 1 from hr.candidate_applications a where a.id=p_application_id and a.tenant_id=p_tenant_id) then
    raise exception 'Candidate application not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('success',true,'files',v_result);
end;
$function$;
