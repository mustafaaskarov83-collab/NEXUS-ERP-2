-- NEXUS ERP 2.0: central document registry foundation.
-- All access is mediated by trusted server-side functions. No direct client table access.

create schema if not exists docs;
revoke all on schema docs from public, anon, authenticated;
grant usage on schema docs to service_role;

create table if not exists docs.document_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid null references core.tenants(id) on delete restrict,
  code text not null,
  category text not null check (category in ('hr','counterparty','internal','project','general')),
  name text not null,
  description text,
  requires_employee boolean not null default false,
  is_system boolean not null default false,
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(),
  constraint document_types_code_format check (code ~ '^[a-z][a-z0-9_]*$'),
  constraint document_types_name_nonempty check (length(btrim(name)) > 0)
);

create unique index if not exists document_types_system_code_uq
  on docs.document_types(code) where tenant_id is null;
create unique index if not exists document_types_tenant_code_uq
  on docs.document_types(tenant_id, code) where tenant_id is not null;

create table if not exists docs.documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references core.tenants(id) on delete restrict,
  company_id uuid null,
  document_type_id uuid not null references docs.document_types(id) on delete restrict,
  employee_id uuid null,
  employment_id uuid null,
  title text not null,
  document_number text,
  status text not null default 'draft'
    check (status in ('draft','in_review','approved','signed','active','rejected','expired','archived','void')),
  issue_date date,
  effective_date date,
  expiry_date date,
  external_reference text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_by_user_id uuid null references auth.users(id) on delete set null,
  updated_by_user_id uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint documents_title_nonempty check (length(btrim(title)) > 0),
  constraint documents_dates_check check (expiry_date is null or effective_date is null or expiry_date >= effective_date),
  constraint documents_tenant_id_id_uq unique (tenant_id, id),
  constraint documents_company_fk foreign key (tenant_id, company_id)
    references core.companies(tenant_id, id) on delete restrict,
  constraint documents_employee_fk foreign key (tenant_id, employee_id)
    references hr.employees(tenant_id, id) on delete restrict,
  constraint documents_employment_fk foreign key (tenant_id, employment_id)
    references hr.employments(tenant_id, id) on delete restrict,
  constraint documents_employment_requires_employee check (employment_id is null or employee_id is not null)
);

create index if not exists documents_tenant_company_created_idx
  on docs.documents(tenant_id, company_id, created_at desc);
create index if not exists documents_employee_idx
  on docs.documents(tenant_id, employee_id, created_at desc) where employee_id is not null;
create index if not exists documents_employment_idx
  on docs.documents(tenant_id, employment_id) where employment_id is not null;
create index if not exists documents_type_status_idx
  on docs.documents(tenant_id, document_type_id, status);

create table if not exists docs.document_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  document_id uuid not null,
  version_number integer not null check (version_number > 0),
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  storage_bucket text not null default 'nexus-documents',
  storage_path text not null,
  checksum_sha256 text,
  change_note text,
  uploaded_by_user_id uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint document_versions_document_fk foreign key (tenant_id, document_id)
    references docs.documents(tenant_id, id) on delete restrict,
  constraint document_versions_number_uq unique (tenant_id, document_id, version_number),
  constraint document_versions_storage_path_uq unique (storage_bucket, storage_path),
  constraint document_versions_file_name_nonempty check (length(btrim(file_name)) > 0),
  constraint document_versions_path_nonempty check (length(btrim(storage_path)) > 0),
  constraint document_versions_checksum_format check (checksum_sha256 is null or checksum_sha256 ~ '^[a-f0-9]{64}$')
);

create index if not exists document_versions_document_idx
  on docs.document_versions(tenant_id, document_id, version_number desc);

create table if not exists docs.document_relations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  document_id uuid not null,
  related_document_id uuid not null,
  relation_type text not null check (relation_type in (
    'generated_from','responds_to','addendum_to','supersedes','attachment_of','related_to'
  )),
  created_by_user_id uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint document_relations_source_fk foreign key (tenant_id, document_id)
    references docs.documents(tenant_id, id) on delete restrict,
  constraint document_relations_target_fk foreign key (tenant_id, related_document_id)
    references docs.documents(tenant_id, id) on delete restrict,
  constraint document_relations_not_self check (document_id <> related_document_id),
  constraint document_relations_unique unique (tenant_id, document_id, related_document_id, relation_type)
);

create index if not exists document_relations_target_idx
  on docs.document_relations(tenant_id, related_document_id);

create table if not exists docs.document_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  document_id uuid not null,
  event_type text not null,
  previous_status text,
  new_status text,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  performed_by_user_id uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint document_events_document_fk foreign key (tenant_id, document_id)
    references docs.documents(tenant_id, id) on delete restrict
);

create index if not exists document_events_document_idx
  on docs.document_events(tenant_id, document_id, created_at desc);

create or replace function docs.validate_document_links()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, docs, hr
as $$
declare
  v_employment_employee_id uuid;
  v_employment_company_id uuid;
  v_type_tenant_id uuid;
  v_requires_employee boolean;
begin
  select dt.tenant_id, dt.requires_employee
    into v_type_tenant_id, v_requires_employee
  from docs.document_types dt
  where dt.id = new.document_type_id and dt.status = 'active';

  if not found then
    raise exception 'Document type is missing or inactive' using errcode = '23503';
  end if;
  if v_type_tenant_id is not null and v_type_tenant_id <> new.tenant_id then
    raise exception 'Document type belongs to another tenant' using errcode = '23514';
  end if;
  if v_requires_employee and new.employee_id is null then
    raise exception 'This document type must be linked to an employee' using errcode = '23514';
  end if;

  if new.employment_id is not null then
    select em.employee_id, em.company_id
      into v_employment_employee_id, v_employment_company_id
    from hr.employments em
    where em.tenant_id = new.tenant_id and em.id = new.employment_id;

    if not found then
      raise exception 'Employment record was not found in this tenant' using errcode = '23503';
    end if;
    if new.employee_id is null then
      new.employee_id := v_employment_employee_id;
    elsif new.employee_id <> v_employment_employee_id then
      raise exception 'Document employee does not match the selected employment' using errcode = '23514';
    end if;
    if new.company_id is null then
      new.company_id := v_employment_company_id;
    elsif new.company_id <> v_employment_company_id then
      raise exception 'Document company does not match the selected employment' using errcode = '23514';
    end if;
  end if;

  new.title := btrim(new.title);
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function docs.validate_document_links() from public, anon, authenticated;
drop trigger if exists documents_validate_links on docs.documents;
create trigger documents_validate_links
before insert or update of tenant_id, company_id, document_type_id, employee_id, employment_id, title
on docs.documents
for each row execute function docs.validate_document_links();

create or replace function docs.capture_document_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, docs
as $$
begin
  if tg_op = 'INSERT' then
    insert into docs.document_events(
      tenant_id, document_id, event_type, new_status, performed_by_user_id
    ) values (
      new.tenant_id, new.id, 'created', new.status, new.created_by_user_id
    );
  elsif old.status is distinct from new.status then
    insert into docs.document_events(
      tenant_id, document_id, event_type, previous_status, new_status, performed_by_user_id
    ) values (
      new.tenant_id, new.id, 'status_changed', old.status, new.status, new.updated_by_user_id
    );
  end if;
  return new;
end;
$$;

revoke all on function docs.capture_document_event() from public, anon, authenticated;
drop trigger if exists documents_capture_event on docs.documents;
create trigger documents_capture_event
after insert or update of status on docs.documents
for each row execute function docs.capture_document_event();

alter table docs.document_types enable row level security;
alter table docs.documents enable row level security;
alter table docs.document_versions enable row level security;
alter table docs.document_relations enable row level security;
alter table docs.document_events enable row level security;

revoke all on all tables in schema docs from public, anon, authenticated;
grant all on all tables in schema docs to service_role;

insert into docs.document_types(code, category, name, description, requires_employee, is_system)
values
  ('employment_contract','hr','Трудовой договор','Основной трудовой договор с сотрудником',true,true),
  ('employment_addendum','hr','Дополнительное соглашение','Изменение условий трудового договора',true,true),
  ('employee_application','hr','Заявление сотрудника','Заявление сотрудника по кадровому вопросу',true,true),
  ('hr_order','hr','Кадровый приказ','Приказ по кадровому событию сотрудника',true,true),
  ('job_description','hr','Должностная инструкция','Должностная инструкция, связанная с сотрудником',true,true),
  ('employee_personal_document','hr','Личный документ сотрудника','Документ личного дела сотрудника',true,true),
  ('employee_military_document','hr','Документ воинского учёта','Документ воинского учёта сотрудника',true,true),
  ('counterparty_contract','counterparty','Договор с контрагентом','Договор с клиентом, поставщиком или подрядчиком',false,true),
  ('counterparty_addendum','counterparty','Дополнительное соглашение контрагента','Изменение договора с контрагентом',false,true),
  ('invoice','counterparty','Счёт','Счёт контрагента',false,true),
  ('act_of_work','counterparty','Акт выполненных работ','Акт оказанных услуг или выполненных работ',false,true),
  ('commercial_offer','counterparty','Коммерческое предложение','Коммерческое предложение контрагента',false,true),
  ('internal_order','internal','Внутренний приказ','Приказ руководителя или группы компаний',false,true),
  ('internal_policy','internal','Положение или регламент','Внутреннее положение, политика или регламент',false,true),
  ('power_of_attorney','internal','Доверенность','Корпоративная доверенность',false,true),
  ('service_memo','internal','Служебная записка','Внутренняя служебная записка',false,true),
  ('project_contract','project','Договор проекта','Договор, относящийся к проекту',false,true),
  ('project_report','project','Отчёт проекта','Отчётная или техническая документация проекта',false,true),
  ('general_attachment','general','Прочий документ','Документ общего назначения',false,true)
on conflict do nothing;

insert into core.permissions(code, module_code, description, is_sensitive, status)
values
  ('documents.documents.read','documents','Просмотр корпоративных документов',true,'active'),
  ('documents.documents.create','documents','Создание корпоративных документов',true,'active'),
  ('documents.documents.update','documents','Изменение черновиков и метаданных документов',true,'active'),
  ('documents.documents.manage','documents','Полное управление корпоративными документами',true,'active'),
  ('hr.documents.read','hr','Просмотр кадровых документов сотрудников',true,'active'),
  ('hr.documents.create','hr','Создание кадровых документов сотрудников',true,'active'),
  ('hr.documents.manage','hr','Управление кадровыми документами сотрудников',true,'active')
on conflict (code) do update
set module_code = excluded.module_code,
    description = excluded.description,
    is_sensitive = excluded.is_sensitive,
    status = excluded.status;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'nexus-documents',
  'nexus-documents',
  false,
  20971520,
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
