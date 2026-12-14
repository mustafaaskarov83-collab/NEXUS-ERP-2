-- Align template placeholders with dotted ERP field paths and tighten actor checks.

alter table docs.document_template_fields
  drop constraint if exists document_template_fields_code_format;

alter table docs.document_template_fields
  add constraint document_template_fields_code_format
  check (field_code ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$' and length(field_code)<=120);

create or replace function docs.template_actor_has_permission(
  p_tenant_id uuid,p_actor_user_id uuid,p_action text
) returns boolean
language plpgsql stable security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_permission text;
begin
  if p_tenant_id is null or p_actor_user_id is null then return false; end if;
  if exists (
    select 1 from core.user_login_aliases ula
    where ula.user_id=p_actor_user_id and ula.status='blocked'
  ) then return false; end if;
  v_permission := case p_action
    when 'read' then 'documents.templates.read'
    when 'create' then 'documents.templates.create'
    when 'manage' then 'documents.templates.manage'
    when 'approve' then 'documents.templates.approve'
    when 'archive' then 'documents.templates.archive'
    else null
  end;
  if v_permission is null then return false; end if;
  return hr.actor_has_permission(p_tenant_id,p_actor_user_id,v_permission,null,null);
end;
$$;

create or replace function docs.api_finalize_document_template_upload(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid,
  p_mime_type text,p_size_bytes bigint,p_storage_path text,p_checksum_sha256 text
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_version docs.document_template_versions%rowtype;
begin
  select * into v_version from docs.document_template_versions
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id
  for update;
  if not found then raise exception 'Версия шаблона не найдена.' using errcode='P0002'; end if;
  if v_version.status<>'pending_upload' then
    raise exception 'Эта загрузка уже завершена или отменена.' using errcode='55000';
  end if;
  if v_version.version_number=1 then
    if not (
      docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'create')
      or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'manage')
    ) then
      raise exception 'Недостаточно прав для завершения загрузки.' using errcode='42501';
    end if;
  elsif not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'manage') then
    raise exception 'Недостаточно прав для завершения загрузки новой версии.' using errcode='42501';
  end if;
  if p_storage_path is distinct from v_version.storage_path
     or p_mime_type is distinct from v_version.mime_type
     or p_size_bytes is distinct from v_version.size_bytes
     or p_checksum_sha256 is null
     or length(p_checksum_sha256)<>64
     or p_checksum_sha256 ~ '[^a-f0-9]' then
    raise exception 'Файл не прошёл проверку пути, формата, размера или контрольной суммы.' using errcode='22023';
  end if;

  update docs.document_template_versions
  set status='draft',checksum_sha256=p_checksum_sha256
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id;

  insert into docs.document_template_events(
    tenant_id,template_id,template_version_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,p_template_id,p_version_id,'version_uploaded',
    jsonb_build_object('version_number',v_version.version_number,
      'file_name',v_version.file_name,'size_bytes',p_size_bytes,'checksum_sha256',p_checksum_sha256),
    p_actor_user_id
  );
  return jsonb_build_object(
    'success',true,'version_id',p_version_id,
    'version_number',v_version.version_number,'status','draft'
  );
end;
$$;

create or replace function docs.api_save_document_template_fields(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,
  p_version_id uuid,p_fields jsonb
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare
  v_status text;
  v_item jsonb;
  v_code text;
  v_label text;
  v_type text;
  v_source text;
  v_required boolean;
  v_format jsonb;
  v_order integer;
  v_count integer := 0;
begin
  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'manage') then
    raise exception 'Недостаточно прав для изменения переменных шаблона.' using errcode='42501';
  end if;
  if p_fields is null or jsonb_typeof(p_fields)<>'array' or jsonb_array_length(p_fields)>100 then
    raise exception 'Передан некорректный список переменных (максимум 100).' using errcode='22023';
  end if;
  select status into v_status from docs.document_template_versions
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id
  for update;
  if not found then raise exception 'Версия шаблона не найдена.' using errcode='P0002'; end if;
  if v_status<>'draft' then
    raise exception 'Переменные можно менять только у черновой версии шаблона.' using errcode='55000';
  end if;

  delete from docs.document_template_fields
  where tenant_id=p_tenant_id and template_id=p_template_id and template_version_id=p_version_id;

  for v_item in select value from jsonb_array_elements(p_fields)
  loop
    v_code := nullif(btrim(v_item->>'field_code'),'');
    v_label := nullif(btrim(v_item->>'label'),'');
    v_type := v_item->>'data_type';
    v_source := nullif(btrim(v_item->>'source_key'),'');
    v_required := coalesce((v_item->>'is_required')::boolean,false);
    v_format := coalesce(v_item->'format_options','{}'::jsonb);
    v_order := coalesce((v_item->>'sort_order')::integer,v_count);

    if jsonb_typeof(v_item)<>'object'
       or v_code is null or v_code !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$'
       or length(v_code)>120
       or v_label is null or length(v_label)>200
       or v_type not in ('text','date','number','money','boolean')
       or v_source is null or v_source !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$'
       or jsonb_typeof(v_format)<>'object' then
      raise exception 'Одна из переменных содержит некорректные данные.' using errcode='22023';
    end if;

    insert into docs.document_template_fields(
      tenant_id,template_id,template_version_id,field_code,label,data_type,
      source_key,is_required,format_options,sort_order
    ) values (
      p_tenant_id,p_template_id,p_version_id,v_code,v_label,v_type,
      v_source,v_required,v_format,v_order
    );
    v_count := v_count+1;
  end loop;

  insert into docs.document_template_events(
    tenant_id,template_id,template_version_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,p_template_id,p_version_id,'fields_updated',
    jsonb_build_object('field_count',v_count),p_actor_user_id
  );
  return jsonb_build_object('success',true,'field_count',v_count);
end;
$$;

revoke all on function docs.template_actor_has_permission(uuid,uuid,text) from public,anon,authenticated;
revoke all on function docs.api_finalize_document_template_upload(uuid,uuid,uuid,uuid,text,bigint,text,text) from public,anon,authenticated;
revoke all on function docs.api_save_document_template_fields(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
