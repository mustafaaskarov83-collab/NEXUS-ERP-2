-- NEXUS Documents: shared, tenant-level template library.
-- Templates are managed through service-role Edge Functions and permission-checked RPCs.
-- No direct browser access is granted to docs tables.

create table if not exists docs.document_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references core.tenants(id) on delete restrict,
  document_type_id uuid not null references docs.document_types(id) on delete restrict,
  code text not null,
  name text not null,
  description text,
  status text not null default 'draft'
    check (status in ('draft','active','archived')),
  created_by_user_id uuid references auth.users(id) on delete set null,
  updated_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint document_templates_tenant_id_id_uq unique (tenant_id,id),
  constraint document_templates_tenant_code_uq unique (tenant_id,code),
  constraint document_templates_code_format check (code ~ '^[a-z][a-z0-9_]{1,79}$'),
  constraint document_templates_name_nonempty check (length(btrim(name)) > 0),
  constraint document_templates_description_length check (description is null or length(description) <= 2000)
);

create index if not exists document_templates_tenant_status_idx
  on docs.document_templates(tenant_id,status,updated_at desc);
create index if not exists document_templates_type_idx
  on docs.document_templates(tenant_id,document_type_id);

create table if not exists docs.document_template_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  template_id uuid not null,
  version_number integer not null check (version_number > 0),
  file_name text not null,
  mime_type text not null check (mime_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  storage_bucket text not null default 'nexus-documents' check (storage_bucket = 'nexus-documents'),
  storage_path text not null,
  checksum_sha256 text,
  status text not null default 'pending_upload'
    check (status in ('pending_upload','draft','active','superseded','archived')),
  change_note text,
  uploaded_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  constraint document_template_versions_template_fk
    foreign key (tenant_id,template_id)
    references docs.document_templates(tenant_id,id) on delete restrict,
  constraint document_template_versions_tenant_template_id_uq
    unique (tenant_id,template_id,id),
  constraint document_template_versions_number_uq
    unique (tenant_id,template_id,version_number),
  constraint document_template_versions_storage_path_uq
    unique (storage_bucket,storage_path),
  constraint document_template_versions_checksum_format
    check (checksum_sha256 is null or checksum_sha256 ~ '^[a-f0-9]{64}$'),
  constraint document_template_versions_checksum_state
    check ((status = 'pending_upload' and checksum_sha256 is null)
        or (status in ('draft','active','superseded') and checksum_sha256 is not null)
        or status = 'archived'),
  constraint document_template_versions_file_name_nonempty
    check (length(btrim(file_name)) > 0),
  constraint document_template_versions_path_scope
    check (storage_path like tenant_id::text || '/templates/' || template_id::text || '/%')
);

create index if not exists document_template_versions_template_idx
  on docs.document_template_versions(tenant_id,template_id,version_number desc);
create unique index if not exists document_template_versions_one_active_uq
  on docs.document_template_versions(tenant_id,template_id) where status='active';

create table if not exists docs.document_template_fields (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  template_id uuid not null,
  template_version_id uuid not null,
  field_code text not null,
  label text not null,
  data_type text not null check (data_type in ('text','date','number','money','boolean')),
  source_key text not null,
  is_required boolean not null default false,
  format_options jsonb not null default '{}'::jsonb
    check (jsonb_typeof(format_options) = 'object'),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint document_template_fields_version_fk
    foreign key (tenant_id,template_id,template_version_id)
    references docs.document_template_versions(tenant_id,template_id,id) on delete restrict,
  constraint document_template_fields_code_uq
    unique (tenant_id,template_version_id,field_code),
  constraint document_template_fields_code_format
    check (field_code ~ '^[a-z][a-z0-9_]{0,79}$'),
  constraint document_template_fields_label_nonempty
    check (length(btrim(label)) > 0),
  constraint document_template_fields_source_key_format
    check (source_key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$')
);

create index if not exists document_template_fields_template_idx
  on docs.document_template_fields(tenant_id,template_id,template_version_id,sort_order);

create table if not exists docs.document_template_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  template_id uuid not null,
  template_version_id uuid,
  event_type text not null,
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  performed_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint document_template_events_template_fk
    foreign key (tenant_id,template_id)
    references docs.document_templates(tenant_id,id) on delete restrict,
  constraint document_template_events_version_fk
    foreign key (tenant_id,template_id,template_version_id)
    references docs.document_template_versions(tenant_id,template_id,id) on delete restrict
);

create index if not exists document_template_events_history_idx
  on docs.document_template_events(tenant_id,template_id,created_at desc);

alter table docs.document_templates enable row level security;
alter table docs.document_template_versions enable row level security;
alter table docs.document_template_fields enable row level security;
alter table docs.document_template_events enable row level security;

revoke all on docs.document_templates,docs.document_template_versions,
  docs.document_template_fields,docs.document_template_events
  from public,anon,authenticated;
grant all on docs.document_templates,docs.document_template_versions,
  docs.document_template_fields,docs.document_template_events to service_role;

insert into core.permissions(code,module_code,description,is_sensitive,status)
values
  ('documents.templates.read','documents','Просмотр библиотеки шаблонов документов',true,'active'),
  ('documents.templates.create','documents','Создание шаблонов документов',true,'active'),
  ('documents.templates.manage','documents','Изменение черновиков и загрузка новых версий шаблонов',true,'active'),
  ('documents.templates.approve','documents','Утверждение версий шаблонов документов',true,'active'),
  ('documents.templates.archive','documents','Архивирование шаблонов документов',true,'active')
on conflict (code) do update
set module_code=excluded.module_code,
    description=excluded.description,
    is_sensitive=excluded.is_sensitive,
    status=excluded.status;

-- The group owner receives template permissions. Other roles receive none by default;
-- the owner can later delegate the permissions through the existing role-management module.
insert into core.role_permissions(tenant_id,role_id,permission_id)
select r.tenant_id,r.id,p.id
from core.roles r
join core.permissions p on p.code in (
  'documents.templates.read',
  'documents.templates.create',
  'documents.templates.manage',
  'documents.templates.approve',
  'documents.templates.archive'
) and p.status='active'
where r.code='group_owner' and r.scope_type='tenant' and r.status='active'
on conflict do nothing;

create or replace function docs.template_actor_has_permission(
  p_tenant_id uuid,p_actor_user_id uuid,p_action text
) returns boolean
language plpgsql stable security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_permission text;
begin
  if p_tenant_id is null or p_actor_user_id is null then return false; end if;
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

create or replace function docs.api_list_document_templates(
  p_tenant_id uuid,p_actor_user_id uuid
) returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_result jsonb;
begin
  if not (
    docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'read')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'create')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'manage')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'approve')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'archive')
  ) then
    raise exception 'Недостаточно прав для просмотра библиотеки шаблонов.' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',t.id,'code',t.code,'name',t.name,'description',t.description,
    'status',t.status,'document_type_id',t.document_type_id,
    'document_type_code',dt.code,'document_type_name',dt.name,
    'category',dt.category,'created_at',t.created_at,'updated_at',t.updated_at,
    'active_version',(
      select jsonb_build_object('id',v.id,'version_number',v.version_number,
        'file_name',v.file_name,'size_bytes',v.size_bytes,'checksum_sha256',v.checksum_sha256,
        'activated_at',v.activated_at)
      from docs.document_template_versions v
      where v.tenant_id=t.tenant_id and v.template_id=t.id and v.status='active'
      limit 1
    ),
    'version_count',(
      select count(*) from docs.document_template_versions v
      where v.tenant_id=t.tenant_id and v.template_id=t.id and v.status<>'pending_upload'
    )
  ) order by t.updated_at desc,t.name),'[]'::jsonb)
  into v_result
  from docs.document_templates t
  join docs.document_types dt on dt.id=t.document_type_id
  where t.tenant_id=p_tenant_id;
  return jsonb_build_object('success',true,'templates',v_result);
end;
$$;

create or replace function docs.api_get_document_template(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid
) returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_template jsonb; v_versions jsonb;
begin
  if not (
    docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'read')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'create')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'manage')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'approve')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'archive')
  ) then
    raise exception 'Недостаточно прав для просмотра шаблона.' using errcode='42501';
  end if;

  select jsonb_build_object(
    'id',t.id,'code',t.code,'name',t.name,'description',t.description,
    'status',t.status,'document_type_id',t.document_type_id,
    'document_type_code',dt.code,'document_type_name',dt.name,'category',dt.category,
    'created_at',t.created_at,'updated_at',t.updated_at
  ) into v_template
  from docs.document_templates t
  join docs.document_types dt on dt.id=t.document_type_id
  where t.tenant_id=p_tenant_id and t.id=p_template_id;

  if v_template is null then
    raise exception 'Шаблон не найден.' using errcode='P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.id,'version_number',v.version_number,'file_name',v.file_name,
    'mime_type',v.mime_type,'size_bytes',v.size_bytes,'checksum_sha256',v.checksum_sha256,
    'status',v.status,'change_note',v.change_note,'created_at',v.created_at,
    'activated_at',v.activated_at,
    'fields',(
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',f.id,'field_code',f.field_code,'label',f.label,'data_type',f.data_type,
        'source_key',f.source_key,'is_required',f.is_required,
        'format_options',f.format_options,'sort_order',f.sort_order
      ) order by f.sort_order,f.field_code),'[]'::jsonb)
      from docs.document_template_fields f
      where f.tenant_id=v.tenant_id and f.template_version_id=v.id
    )
  ) order by v.version_number desc),'[]'::jsonb)
  into v_versions
  from docs.document_template_versions v
  where v.tenant_id=p_tenant_id and v.template_id=p_template_id;

  return jsonb_build_object('success',true,'template',v_template,'versions',v_versions);
end;
$$;

create or replace function docs.api_create_document_template(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_type_id uuid,
  p_code text,p_name text,p_description text default null
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_id uuid;
begin
  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'create') then
    raise exception 'Недостаточно прав для создания шаблона.' using errcode='42501';
  end if;
  if p_document_type_id is null
     or nullif(btrim(p_code),'') is null
     or p_code !~ '^[a-z][a-z0-9_]{1,79}$'
     or nullif(btrim(p_name),'') is null
     or length(p_name)>200
     or (p_description is not null and length(p_description)>2000) then
    raise exception 'Проверьте код, название, тип и описание шаблона.' using errcode='22023';
  end if;
  if not exists (
    select 1 from docs.document_types dt
    where dt.id=p_document_type_id and dt.status='active'
      and (dt.tenant_id is null or dt.tenant_id=p_tenant_id)
  ) then
    raise exception 'Выбранный тип документа недоступен этой группе компаний.' using errcode='22023';
  end if;

  insert into docs.document_templates(
    tenant_id,document_type_id,code,name,description,created_by_user_id,updated_by_user_id
  ) values (
    p_tenant_id,p_document_type_id,lower(btrim(p_code)),btrim(p_name),
    nullif(btrim(p_description),''),p_actor_user_id,p_actor_user_id
  ) returning id into v_id;

  insert into docs.document_template_events(
    tenant_id,template_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,v_id,'template_created',
    jsonb_build_object('code',lower(btrim(p_code)),'name',btrim(p_name)),p_actor_user_id
  );
  return jsonb_build_object('success',true,'template_id',v_id);
end;
$$;

create or replace function docs.api_update_document_template(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,
  p_code text,p_name text,p_description text
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_template docs.document_templates%rowtype;
begin
  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'manage') then
    raise exception 'Недостаточно прав для изменения шаблона.' using errcode='42501';
  end if;
  select * into v_template from docs.document_templates
  where tenant_id=p_tenant_id and id=p_template_id for update;
  if not found then raise exception 'Шаблон не найден.' using errcode='P0002'; end if;
  if v_template.status<>'draft' then
    raise exception 'Реквизиты можно изменять только у шаблона в статусе черновика.' using errcode='55000';
  end if;
  if nullif(btrim(p_code),'') is null or p_code !~ '^[a-z][a-z0-9_]{1,79}$'
     or nullif(btrim(p_name),'') is null or length(p_name)>200
     or (p_description is not null and length(p_description)>2000) then
    raise exception 'Проверьте код, название и описание шаблона.' using errcode='22023';
  end if;
  update docs.document_templates
  set code=lower(btrim(p_code)),name=btrim(p_name),
      description=nullif(btrim(p_description),''),updated_by_user_id=p_actor_user_id,updated_at=now()
  where tenant_id=p_tenant_id and id=p_template_id;
  insert into docs.document_template_events(tenant_id,template_id,event_type,details,performed_by_user_id)
  values(p_tenant_id,p_template_id,'template_updated',
    jsonb_build_object('code',lower(btrim(p_code)),'name',btrim(p_name)),p_actor_user_id);
  return jsonb_build_object('success',true);
end;
$$;

create or replace function docs.api_prepare_document_template_upload(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,
  p_file_name text,p_mime_type text,p_size_bytes bigint,p_change_note text default null
) returns jsonb
language plpgsql security definer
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
  select * into v_template from docs.document_templates
  where tenant_id=p_tenant_id and id=p_template_id for update;
  if not found then raise exception 'Шаблон не найден.' using errcode='P0002'; end if;
  if v_template.status='archived' then
    raise exception 'Нельзя добавлять версии в архивный шаблон.' using errcode='55000';
  end if;

  if exists(select 1 from docs.document_template_versions v
      where v.tenant_id=p_tenant_id and v.template_id=p_template_id) then
    v_permission_action := 'manage';
  else
    v_permission_action := 'create';
  end if;
  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,v_permission_action) then
    raise exception 'Недостаточно прав для загрузки версии шаблона.' using errcode='42501';
  end if;

  if nullif(btrim(p_file_name),'') is null or length(p_file_name)>255
     or p_file_name !~* '\.docx$'
     or p_mime_type<>'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
     or p_size_bytes is null or p_size_bytes<1 or p_size_bytes>20971520 then
    raise exception 'Шаблон должен быть файлом DOCX размером от 1 байта до 20 МБ.' using errcode='22023';
  end if;

  select coalesce(max(version_number),0)+1 into v_version_number
  from docs.document_template_versions
  where tenant_id=p_tenant_id and template_id=p_template_id;

  v_version_id := gen_random_uuid();
  v_safe_name := regexp_replace(btrim(p_file_name),'[^A-Za-z0-9._-]+','_','g');
  v_safe_name := regexp_replace(v_safe_name,'^\.+','');
  if v_safe_name='' then v_safe_name := 'template.docx'; end if;
  v_path := p_tenant_id::text||'/templates/'||p_template_id::text||'/'||
            v_version_id::text||'-'||v_safe_name;

  insert into docs.document_template_versions(
    tenant_id,template_id,version_number,file_name,mime_type,size_bytes,
    storage_path,status,change_note,uploaded_by_user_id
  ) values (
    p_tenant_id,p_template_id,v_version_number,btrim(p_file_name),p_mime_type,p_size_bytes,
    v_path,'pending_upload',nullif(btrim(p_change_note),''),p_actor_user_id
  );

  insert into docs.document_template_events(
    tenant_id,template_id,template_version_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,p_template_id,v_version_id,'version_upload_prepared',
    jsonb_build_object('version_number',v_version_number,'file_name',btrim(p_file_name)),p_actor_user_id
  );

  return jsonb_build_object(
    'success',true,'version_id',v_version_id,'version_number',v_version_number,
    'storage_bucket','nexus-documents','storage_path',v_path
  );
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
     or p_checksum_sha256 is null
     or p_checksum_sha256 !~ '^[a-f0-9]{64}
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
  return jsonb_build_object('success',true,'version_id',p_version_id,'status','draft');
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
       or v_code is null or v_code !~ '^[a-z][a-z0-9_]{0,79}$'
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

create or replace function docs.api_activate_document_template_version(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_version docs.document_template_versions%rowtype;
begin
  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'approve') then
    raise exception 'Недостаточно прав для утверждения версии шаблона.' using errcode='42501';
  end if;
  perform 1 from docs.document_templates
  where tenant_id=p_tenant_id and id=p_template_id and status<>'archived'
  for update;
  if not found then raise exception 'Шаблон не найден или находится в архиве.' using errcode='P0002'; end if;

  select * into v_version from docs.document_template_versions
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id
  for update;
  if not found then raise exception 'Версия шаблона не найдена.' using errcode='P0002'; end if;
  if v_version.status<>'draft' or v_version.checksum_sha256 is null then
    raise exception 'Утвердить можно только полностью загруженную черновую версию.' using errcode='55000';
  end if;

  update docs.document_template_versions
  set status='superseded'
  where tenant_id=p_tenant_id and template_id=p_template_id and status='active';
  update docs.document_template_versions
  set status='active',activated_at=now()
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id;
  update docs.document_templates
  set status='active',updated_by_user_id=p_actor_user_id,updated_at=now()
  where tenant_id=p_tenant_id and id=p_template_id;

  insert into docs.document_template_events(
    tenant_id,template_id,template_version_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,p_template_id,p_version_id,'version_activated',
    jsonb_build_object('version_number',v_version.version_number),p_actor_user_id
  );
  return jsonb_build_object('success',true,'version_id',p_version_id,'status','active');
end;
$$;

create or replace function docs.api_archive_document_template(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
begin
  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'archive') then
    raise exception 'Недостаточно прав для архивирования шаблона.' using errcode='42501';
  end if;
  perform 1 from docs.document_templates
  where tenant_id=p_tenant_id and id=p_template_id for update;
  if not found then raise exception 'Шаблон не найден.' using errcode='P0002'; end if;

  update docs.document_templates
  set status='archived',updated_by_user_id=p_actor_user_id,updated_at=now()
  where tenant_id=p_tenant_id and id=p_template_id;
  update docs.document_template_versions
  set status='archived'
  where tenant_id=p_tenant_id and template_id=p_template_id
    and status in ('pending_upload','draft','active','superseded');

  insert into docs.document_template_events(
    tenant_id,template_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,p_template_id,'template_archived','{}'::jsonb,p_actor_user_id
  );
  return jsonb_build_object('success',true,'status','archived');
end;
$$;

create or replace function docs.api_document_template_file_access(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_version docs.document_template_versions%rowtype;
begin
  if not (
    docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'read')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'manage')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'approve')
  ) then
    raise exception 'Недостаточно прав для скачивания шаблона.' using errcode='42501';
  end if;
  select * into v_version from docs.document_template_versions
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id;
  if not found or v_version.status='pending_upload' then
    raise exception 'Файл шаблона не найден или ещё не загружен.' using errcode='P0002';
  end if;
  return jsonb_build_object(
    'storage_bucket',v_version.storage_bucket,'storage_path',v_version.storage_path,
    'file_name',v_version.file_name,'mime_type',v_version.mime_type,
    'size_bytes',v_version.size_bytes,'version_number',v_version.version_number
  );
end;
$$;

-- Version file metadata is immutable after successful upload.
create or replace function docs.protect_document_template_version()
returns trigger
language plpgsql security definer
set search_path=pg_catalog,docs
as $$
begin
  if tg_op='DELETE' then
    if old.status<>'pending_upload' then
      raise exception 'Загруженные версии шаблонов нельзя удалять.' using errcode='55000';
    end if;
    return old;
  end if;
  if old.status<>'pending_upload' and (
    new.tenant_id is distinct from old.tenant_id
    or new.template_id is distinct from old.template_id
    or new.version_number is distinct from old.version_number
    or new.file_name is distinct from old.file_name
    or new.mime_type is distinct from old.mime_type
    or new.size_bytes is distinct from old.size_bytes
    or new.storage_bucket is distinct from old.storage_bucket
    or new.storage_path is distinct from old.storage_path
    or new.checksum_sha256 is distinct from old.checksum_sha256
    or new.change_note is distinct from old.change_note
  ) then
    raise exception 'Содержимое загруженной версии шаблона неизменяемо.' using errcode='55000';
  end if;
  return new;
end;
$$;

create or replace function docs.protect_document_template_fields()
returns trigger
language plpgsql security definer
set search_path=pg_catalog,docs
as $$
declare v_tenant_id uuid; v_version_id uuid; v_status text;
begin
  if tg_op='DELETE' then
    v_tenant_id:=old.tenant_id; v_version_id:=old.template_version_id;
  else
    v_tenant_id:=new.tenant_id; v_version_id:=new.template_version_id;
  end if;
  select status into v_status from docs.document_template_versions
  where tenant_id=v_tenant_id and id=v_version_id;
  if v_status is distinct from 'draft' then
    raise exception 'Переменные можно менять только в черновой версии шаблона.' using errcode='55000';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists document_template_versions_immutable on docs.document_template_versions;
create trigger document_template_versions_immutable
before update or delete on docs.document_template_versions
for each row execute function docs.protect_document_template_version();

drop trigger if exists document_template_fields_draft_only on docs.document_template_fields;
create trigger document_template_fields_draft_only
before insert or update or delete on docs.document_template_fields
for each row execute function docs.protect_document_template_fields();

create or replace function public.nexus_document_templates_list(
  p_tenant_id uuid,p_actor_user_id uuid
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_list_document_templates(p_tenant_id,p_actor_user_id); $$;

create or replace function public.nexus_document_templates_get(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_get_document_template(p_tenant_id,p_actor_user_id,p_template_id); $$;

create or replace function public.nexus_document_templates_create(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_type_id uuid,
  p_code text,p_name text,p_description text
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_create_document_template(p_tenant_id,p_actor_user_id,p_document_type_id,p_code,p_name,p_description); $$;

create or replace function public.nexus_document_templates_update(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,
  p_code text,p_name text,p_description text
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_update_document_template(p_tenant_id,p_actor_user_id,p_template_id,p_code,p_name,p_description); $$;

create or replace function public.nexus_document_templates_prepare_upload(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,
  p_file_name text,p_mime_type text,p_size_bytes bigint,p_change_note text
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_prepare_document_template_upload(p_tenant_id,p_actor_user_id,p_template_id,p_file_name,p_mime_type,p_size_bytes,p_change_note); $$;

create or replace function public.nexus_document_templates_finalize_upload(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid,
  p_mime_type text,p_size_bytes bigint,p_storage_path text,p_checksum_sha256 text
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_finalize_document_template_upload(p_tenant_id,p_actor_user_id,p_template_id,p_version_id,p_mime_type,p_size_bytes,p_storage_path,p_checksum_sha256); $$;

create or replace function public.nexus_document_templates_save_fields(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid,p_fields jsonb
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_save_document_template_fields(p_tenant_id,p_actor_user_id,p_template_id,p_version_id,p_fields); $$;

create or replace function public.nexus_document_templates_activate(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_activate_document_template_version(p_tenant_id,p_actor_user_id,p_template_id,p_version_id); $$;

create or replace function public.nexus_document_templates_archive(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_archive_document_template(p_tenant_id,p_actor_user_id,p_template_id); $$;

create or replace function public.nexus_document_templates_file_access(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_document_template_file_access(p_tenant_id,p_actor_user_id,p_template_id,p_version_id); $$;

revoke all on function docs.template_actor_has_permission(uuid,uuid,text) from public,anon,authenticated;
revoke all on function docs.api_list_document_templates(uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_get_document_template(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_create_document_template(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function docs.api_update_document_template(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function docs.api_prepare_document_template_upload(uuid,uuid,uuid,text,text,bigint,text) from public,anon,authenticated;
revoke all on function docs.api_finalize_document_template_upload(uuid,uuid,uuid,uuid,text,bigint,text,text) from public,anon,authenticated;
revoke all on function docs.api_save_document_template_fields(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function docs.api_activate_document_template_version(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_archive_document_template(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_document_template_file_access(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.protect_document_template_version() from public,anon,authenticated;
revoke all on function docs.protect_document_template_fields() from public,anon,authenticated;

revoke all on function public.nexus_document_templates_list(uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_get(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_create(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_update(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_prepare_upload(uuid,uuid,uuid,text,text,bigint,text) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_finalize_upload(uuid,uuid,uuid,uuid,text,bigint,text,text) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_save_fields(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_activate(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_archive(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_file_access(uuid,uuid,uuid,uuid) from public,anon,authenticated;

grant execute on function public.nexus_document_templates_list(uuid,uuid) to service_role;
grant execute on function public.nexus_document_templates_get(uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_document_templates_create(uuid,uuid,uuid,text,text,text) to service_role;
grant execute on function public.nexus_document_templates_update(uuid,uuid,uuid,text,text,text) to service_role;
grant execute on function public.nexus_document_templates_prepare_upload(uuid,uuid,uuid,text,text,bigint,text) to service_role;
grant execute on function public.nexus_document_templates_finalize_upload(uuid,uuid,uuid,uuid,text,bigint,text,text) to service_role;
grant execute on function public.nexus_document_templates_save_fields(uuid,uuid,uuid,uuid,jsonb) to service_role;
grant execute on function public.nexus_document_templates_activate(uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_document_templates_archive(uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_document_templates_file_access(uuid,uuid,uuid,uuid) to service_role;
 then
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
  return jsonb_build_object('success',true,'version_id',p_version_id,'status','draft');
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
       or v_code is null or v_code !~ '^[a-z][a-z0-9_]{0,79}$'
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

create or replace function docs.api_activate_document_template_version(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_version docs.document_template_versions%rowtype;
begin
  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'approve') then
    raise exception 'Недостаточно прав для утверждения версии шаблона.' using errcode='42501';
  end if;
  perform 1 from docs.document_templates
  where tenant_id=p_tenant_id and id=p_template_id and status<>'archived'
  for update;
  if not found then raise exception 'Шаблон не найден или находится в архиве.' using errcode='P0002'; end if;

  select * into v_version from docs.document_template_versions
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id
  for update;
  if not found then raise exception 'Версия шаблона не найдена.' using errcode='P0002'; end if;
  if v_version.status<>'draft' or v_version.checksum_sha256 is null then
    raise exception 'Утвердить можно только полностью загруженную черновую версию.' using errcode='55000';
  end if;

  update docs.document_template_versions
  set status='superseded'
  where tenant_id=p_tenant_id and template_id=p_template_id and status='active';
  update docs.document_template_versions
  set status='active',activated_at=now()
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id;
  update docs.document_templates
  set status='active',updated_by_user_id=p_actor_user_id,updated_at=now()
  where tenant_id=p_tenant_id and id=p_template_id;

  insert into docs.document_template_events(
    tenant_id,template_id,template_version_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,p_template_id,p_version_id,'version_activated',
    jsonb_build_object('version_number',v_version.version_number),p_actor_user_id
  );
  return jsonb_build_object('success',true,'version_id',p_version_id,'status','active');
end;
$$;

create or replace function docs.api_archive_document_template(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
begin
  if not docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'archive') then
    raise exception 'Недостаточно прав для архивирования шаблона.' using errcode='42501';
  end if;
  perform 1 from docs.document_templates
  where tenant_id=p_tenant_id and id=p_template_id for update;
  if not found then raise exception 'Шаблон не найден.' using errcode='P0002'; end if;

  update docs.document_templates
  set status='archived',updated_by_user_id=p_actor_user_id,updated_at=now()
  where tenant_id=p_tenant_id and id=p_template_id;
  update docs.document_template_versions
  set status='archived'
  where tenant_id=p_tenant_id and template_id=p_template_id
    and status in ('pending_upload','draft','active','superseded');

  insert into docs.document_template_events(
    tenant_id,template_id,event_type,details,performed_by_user_id
  ) values (
    p_tenant_id,p_template_id,'template_archived','{}'::jsonb,p_actor_user_id
  );
  return jsonb_build_object('success',true,'status','archived');
end;
$$;

create or replace function docs.api_document_template_file_access(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,core,hr,docs
as $$
declare v_version docs.document_template_versions%rowtype;
begin
  if not (
    docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'read')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'manage')
    or docs.template_actor_has_permission(p_tenant_id,p_actor_user_id,'approve')
  ) then
    raise exception 'Недостаточно прав для скачивания шаблона.' using errcode='42501';
  end if;
  select * into v_version from docs.document_template_versions
  where tenant_id=p_tenant_id and template_id=p_template_id and id=p_version_id;
  if not found or v_version.status='pending_upload' then
    raise exception 'Файл шаблона не найден или ещё не загружен.' using errcode='P0002';
  end if;
  return jsonb_build_object(
    'storage_bucket',v_version.storage_bucket,'storage_path',v_version.storage_path,
    'file_name',v_version.file_name,'mime_type',v_version.mime_type,
    'size_bytes',v_version.size_bytes,'version_number',v_version.version_number
  );
end;
$$;

-- Version file metadata is immutable after successful upload.
create or replace function docs.protect_document_template_version()
returns trigger
language plpgsql security definer
set search_path=pg_catalog,docs
as $$
begin
  if tg_op='DELETE' then
    if old.status<>'pending_upload' then
      raise exception 'Загруженные версии шаблонов нельзя удалять.' using errcode='55000';
    end if;
    return old;
  end if;
  if old.status<>'pending_upload' and (
    new.tenant_id is distinct from old.tenant_id
    or new.template_id is distinct from old.template_id
    or new.version_number is distinct from old.version_number
    or new.file_name is distinct from old.file_name
    or new.mime_type is distinct from old.mime_type
    or new.size_bytes is distinct from old.size_bytes
    or new.storage_bucket is distinct from old.storage_bucket
    or new.storage_path is distinct from old.storage_path
    or new.checksum_sha256 is distinct from old.checksum_sha256
    or new.change_note is distinct from old.change_note
  ) then
    raise exception 'Содержимое загруженной версии шаблона неизменяемо.' using errcode='55000';
  end if;
  return new;
end;
$$;

create or replace function docs.protect_document_template_fields()
returns trigger
language plpgsql security definer
set search_path=pg_catalog,docs
as $$
declare v_tenant_id uuid; v_version_id uuid; v_status text;
begin
  if tg_op='DELETE' then
    v_tenant_id:=old.tenant_id; v_version_id:=old.template_version_id;
  else
    v_tenant_id:=new.tenant_id; v_version_id:=new.template_version_id;
  end if;
  select status into v_status from docs.document_template_versions
  where tenant_id=v_tenant_id and id=v_version_id;
  if v_status is distinct from 'draft' then
    raise exception 'Переменные можно менять только в черновой версии шаблона.' using errcode='55000';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists document_template_versions_immutable on docs.document_template_versions;
create trigger document_template_versions_immutable
before update or delete on docs.document_template_versions
for each row execute function docs.protect_document_template_version();

drop trigger if exists document_template_fields_draft_only on docs.document_template_fields;
create trigger document_template_fields_draft_only
before insert or update or delete on docs.document_template_fields
for each row execute function docs.protect_document_template_fields();

create or replace function public.nexus_document_templates_list(
  p_tenant_id uuid,p_actor_user_id uuid
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_list_document_templates(p_tenant_id,p_actor_user_id); $$;

create or replace function public.nexus_document_templates_get(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_get_document_template(p_tenant_id,p_actor_user_id,p_template_id); $$;

create or replace function public.nexus_document_templates_create(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_type_id uuid,
  p_code text,p_name text,p_description text
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_create_document_template(p_tenant_id,p_actor_user_id,p_document_type_id,p_code,p_name,p_description); $$;

create or replace function public.nexus_document_templates_update(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,
  p_code text,p_name text,p_description text
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_update_document_template(p_tenant_id,p_actor_user_id,p_template_id,p_code,p_name,p_description); $$;

create or replace function public.nexus_document_templates_prepare_upload(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,
  p_file_name text,p_mime_type text,p_size_bytes bigint,p_change_note text
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_prepare_document_template_upload(p_tenant_id,p_actor_user_id,p_template_id,p_file_name,p_mime_type,p_size_bytes,p_change_note); $$;

create or replace function public.nexus_document_templates_finalize_upload(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid,
  p_mime_type text,p_size_bytes bigint,p_storage_path text,p_checksum_sha256 text
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_finalize_document_template_upload(p_tenant_id,p_actor_user_id,p_template_id,p_version_id,p_mime_type,p_size_bytes,p_storage_path,p_checksum_sha256); $$;

create or replace function public.nexus_document_templates_save_fields(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid,p_fields jsonb
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_save_document_template_fields(p_tenant_id,p_actor_user_id,p_template_id,p_version_id,p_fields); $$;

create or replace function public.nexus_document_templates_activate(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_activate_document_template_version(p_tenant_id,p_actor_user_id,p_template_id,p_version_id); $$;

create or replace function public.nexus_document_templates_archive(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_archive_document_template(p_tenant_id,p_actor_user_id,p_template_id); $$;

create or replace function public.nexus_document_templates_file_access(
  p_tenant_id uuid,p_actor_user_id uuid,p_template_id uuid,p_version_id uuid
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_document_template_file_access(p_tenant_id,p_actor_user_id,p_template_id,p_version_id); $$;

revoke all on function docs.template_actor_has_permission(uuid,uuid,text) from public,anon,authenticated;
revoke all on function docs.api_list_document_templates(uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_get_document_template(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_create_document_template(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function docs.api_update_document_template(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function docs.api_prepare_document_template_upload(uuid,uuid,uuid,text,text,bigint,text) from public,anon,authenticated;
revoke all on function docs.api_finalize_document_template_upload(uuid,uuid,uuid,uuid,text,bigint,text,text) from public,anon,authenticated;
revoke all on function docs.api_save_document_template_fields(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function docs.api_activate_document_template_version(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_archive_document_template(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_document_template_file_access(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.protect_document_template_version() from public,anon,authenticated;
revoke all on function docs.protect_document_template_fields() from public,anon,authenticated;

revoke all on function public.nexus_document_templates_list(uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_get(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_create(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_update(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_prepare_upload(uuid,uuid,uuid,text,text,bigint,text) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_finalize_upload(uuid,uuid,uuid,uuid,text,bigint,text,text) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_save_fields(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_activate(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_archive(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_document_templates_file_access(uuid,uuid,uuid,uuid) from public,anon,authenticated;

grant execute on function public.nexus_document_templates_list(uuid,uuid) to service_role;
grant execute on function public.nexus_document_templates_get(uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_document_templates_create(uuid,uuid,uuid,text,text,text) to service_role;
grant execute on function public.nexus_document_templates_update(uuid,uuid,uuid,text,text,text) to service_role;
grant execute on function public.nexus_document_templates_prepare_upload(uuid,uuid,uuid,text,text,bigint,text) to service_role;
grant execute on function public.nexus_document_templates_finalize_upload(uuid,uuid,uuid,uuid,text,bigint,text,text) to service_role;
grant execute on function public.nexus_document_templates_save_fields(uuid,uuid,uuid,uuid,jsonb) to service_role;
grant execute on function public.nexus_document_templates_activate(uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_document_templates_archive(uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_document_templates_file_access(uuid,uuid,uuid,uuid) to service_role;
