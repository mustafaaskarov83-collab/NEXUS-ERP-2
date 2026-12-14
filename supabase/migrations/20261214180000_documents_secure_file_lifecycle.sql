-- Secure file lifecycle for DOCUMENTS.
-- All file operations are authorized through the same document permission model.

create or replace function docs.api_document_file_access(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_id uuid,p_action text,p_version_id uuid default null
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, core, hr, docs
as $$
declare v_doc docs.documents%rowtype; v_category text; v_version docs.document_versions%rowtype;
begin
  if p_action not in ('upload','download') then
    raise exception 'Недопустимая операция с файлом.' using errcode='22023';
  end if;
  select d.* into v_doc from docs.documents d
  where d.tenant_id=p_tenant_id and d.id=p_document_id;
  if v_doc.id is null then raise exception 'Документ не найден.' using errcode='P0002'; end if;
  select dt.category into v_category from docs.document_types dt where dt.id=v_doc.document_type_id;
  if not docs.actor_can_access_document(
    p_tenant_id,p_actor_user_id,v_doc.company_id,v_doc.employee_id,v_category,
    case when p_action='upload' then 'update' else 'read' end
  ) then
    raise exception 'Недостаточно прав для работы с файлом этого документа.' using errcode='42501';
  end if;
  if p_action='upload' then
    if v_doc.status not in ('draft','rejected') then
      raise exception 'Добавлять файлы можно только в черновик или отклонённый документ.' using errcode='55000';
    end if;
    return jsonb_build_object('success',true,'document_id',v_doc.id,'tenant_id',v_doc.tenant_id);
  end if;
  if p_version_id is null then raise exception 'Не выбрана версия файла.' using errcode='22023'; end if;
  select * into v_version from docs.document_versions
  where tenant_id=p_tenant_id and document_id=p_document_id and id=p_version_id;
  if v_version.id is null then raise exception 'Версия файла не найдена.' using errcode='P0002'; end if;
  return jsonb_build_object(
    'success',true,'document_id',v_doc.id,'storage_bucket',v_version.storage_bucket,
    'storage_path',v_version.storage_path,'file_name',v_version.file_name,
    'mime_type',v_version.mime_type,'size_bytes',v_version.size_bytes,
    'version_number',v_version.version_number
  );
end;
$$;

create or replace function docs.api_register_document_version(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_id uuid,p_file_name text,
  p_mime_type text,p_size_bytes bigint,p_storage_path text,p_change_note text default null
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, core, hr, docs
as $$
declare v_doc docs.documents%rowtype; v_category text; v_version_number integer; v_version_id uuid;
begin
  if nullif(btrim(p_file_name),'') is null or length(p_file_name)>255
     or p_size_bytes is null or p_size_bytes<1 or p_size_bytes>20971520
     or p_mime_type not in (
       'application/pdf','image/jpeg','image/png','application/msword',
       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
       'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
       'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation'
     )
     or p_storage_path !~ ('^'||p_tenant_id::text||'/'||p_document_id::text||'/[0-9a-f-]{36}-[A-Za-z0-9._-]+$') then
    raise exception 'Метаданные файла не прошли проверку.' using errcode='22023';
  end if;
  select d.* into v_doc from docs.documents d
  where d.tenant_id=p_tenant_id and d.id=p_document_id for update;
  if v_doc.id is null then raise exception 'Документ не найден.' using errcode='P0002'; end if;
  select dt.category into v_category from docs.document_types dt where dt.id=v_doc.document_type_id;
  if v_doc.status not in ('draft','rejected') then
    raise exception 'Добавлять файлы можно только в черновик или отклонённый документ.' using errcode='55000';
  end if;
  if not docs.actor_can_access_document(
    p_tenant_id,p_actor_user_id,v_doc.company_id,v_doc.employee_id,v_category,'update'
  ) then raise exception 'Недостаточно прав для загрузки файла.' using errcode='42501'; end if;
  select coalesce(max(version_number),0)+1 into v_version_number
  from docs.document_versions where tenant_id=p_tenant_id and document_id=p_document_id;
  insert into docs.document_versions(
    tenant_id,document_id,version_number,file_name,mime_type,size_bytes,
    storage_bucket,storage_path,change_note,uploaded_by_user_id
  ) values (
    p_tenant_id,p_document_id,v_version_number,btrim(p_file_name),p_mime_type,p_size_bytes,
    'nexus-documents',p_storage_path,nullif(btrim(p_change_note),''),p_actor_user_id
  ) returning id into v_version_id;
  insert into docs.document_events(tenant_id,document_id,event_type,details,performed_by_user_id)
  values (
    p_tenant_id,p_document_id,'file_uploaded',
    jsonb_build_object('version_id',v_version_id,'version_number',v_version_number,
      'file_name',btrim(p_file_name),'size_bytes',p_size_bytes,'mime_type',p_mime_type),
    p_actor_user_id
  );
  return jsonb_build_object('success',true,'version_id',v_version_id,'version_number',v_version_number);
end;
$$;

revoke all on function docs.api_document_file_access(uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
revoke all on function docs.api_register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function docs.api_document_file_access(uuid,uuid,uuid,text,uuid) to service_role;
grant execute on function docs.api_register_document_version(uuid,uuid,uuid,text,text,bigint,text,text) to service_role;

create or replace function public.nexus_documents_file_access(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_id uuid,p_action text,p_version_id uuid default null
) returns jsonb language sql security definer set search_path = pg_catalog, docs
as $$ select docs.api_document_file_access(p_tenant_id,p_actor_user_id,p_document_id,p_action,p_version_id); $$;

create or replace function public.nexus_documents_register_version(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_id uuid,p_file_name text,
  p_mime_type text,p_size_bytes bigint,p_storage_path text,p_change_note text default null
) returns jsonb language sql security definer set search_path = pg_catalog, docs
as $$ select docs.api_register_document_version(
  p_tenant_id,p_actor_user_id,p_document_id,p_file_name,p_mime_type,p_size_bytes,p_storage_path,p_change_note
); $$;

revoke all on function public.nexus_documents_file_access(uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
revoke all on function public.nexus_documents_register_version(uuid,uuid,uuid,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.nexus_documents_file_access(uuid,uuid,uuid,text,uuid) to service_role;
grant execute on function public.nexus_documents_register_version(uuid,uuid,uuid,text,text,bigint,text,text) to service_role;
