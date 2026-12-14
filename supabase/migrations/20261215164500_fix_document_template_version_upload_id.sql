-- Fix generated template version ID mismatch during upload preparation.
-- The generated ID must be explicitly inserted before the event references it.

create or replace function docs.api_prepare_document_template_upload(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_template_id uuid,
  p_file_name text,
  p_mime_type text,
  p_size_bytes bigint,
  p_change_note text default null
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare
  v_template docs.document_templates%rowtype;
  v_version_id uuid;
  v_version_number integer;
  v_safe_name text;
  v_path text;
  v_permission_action text;
begin
  select * into v_template
  from docs.document_templates
  where tenant_id=p_tenant_id and id=p_template_id
  for update;

  if not found then
    raise exception 'Шаблон не найден.' using errcode='P0002';
  end if;
  if v_template.status='archived' then
    raise exception 'Нельзя добавлять версии в архивный шаблон.' using errcode='55000';
  end if;

  if exists (
    select 1 from docs.document_template_versions v
    where v.tenant_id=p_tenant_id and v.template_id=p_template_id
  ) then
    v_permission_action := 'manage';
  else
    v_permission_action := 'create';
  end if;

  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,v_permission_action) then
    raise exception 'Недостаточно прав для загрузки версии шаблона.' using errcode='42501';
  end if;

  if nullif(btrim(p_file_name),'') is null
     or length(p_file_name)>255
     or right(lower(btrim(p_file_name)),5)<>'.docx'
     or p_mime_type<>'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
     or p_size_bytes is null or p_size_bytes<1 or p_size_bytes>20971520 then
    raise exception 'Шаблон должен быть файлом DOCX размером от 1 байта до 20 МБ.' using errcode='22023';
  end if;

  select coalesce(max(version_number),0)+1
  into v_version_number
  from docs.document_template_versions
  where tenant_id=p_tenant_id and template_id=p_template_id;

  v_version_id := gen_random_uuid();
  v_safe_name := regexp_replace(btrim(p_file_name),'[^A-Za-z0-9._-]+','_','g');
  v_safe_name := regexp_replace(v_safe_name,'^[.]+','');
  if v_safe_name='' then v_safe_name := 'template.docx'; end if;

  v_path := p_tenant_id::text||'/templates/'||p_template_id::text||'/'||
            v_version_id::text||'-'||v_safe_name;

  insert into docs.document_template_versions(
    id,tenant_id,template_id,version_number,file_name,mime_type,size_bytes,
    storage_path,status,change_note,uploaded_by_user_id
  ) values (
    v_version_id,p_tenant_id,p_template_id,v_version_number,btrim(p_file_name),
    p_mime_type,p_size_bytes,v_path,'pending_upload',
    nullif(btrim(p_change_note),''),p_actor_user_id
  );

  insert into docs.document_template_events(
    tenant_id,template_id,template_version_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,p_template_id,v_version_id,'version_upload_prepared',
    jsonb_build_object('version_number',v_version_number,'file_name',btrim(p_file_name)),
    p_actor_user_id
  );

  return jsonb_build_object(
    'success',true,'version_id',v_version_id,'version_number',v_version_number,
    'storage_bucket','nexus-documents','storage_path',v_path
  );
end;
$$;

revoke all on function docs.api_prepare_document_template_upload(uuid,uuid,uuid,text,text,bigint,text)
from public,anon,authenticated;
