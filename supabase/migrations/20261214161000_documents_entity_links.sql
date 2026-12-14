-- Extend the central document registry with typed links to ERP entities.
-- HR employee/employment links are validated against existing CORE/HR records.
-- Links to modules not yet implemented remain polymorphic and tenant-scoped.

create table if not exists docs.document_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  document_id uuid not null,
  entity_type text not null check (entity_type in (
    'employee','employment','company','party','project','candidate',
    'position','vehicle','inventory_item','procurement_request','other'
  )),
  entity_id uuid not null,
  link_role text not null default 'subject'
    check (link_role in ('subject','issuer','recipient','responsible','source','related')),
  created_by_user_id uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint document_links_document_fk foreign key (tenant_id, document_id)
    references docs.documents(tenant_id, id) on delete restrict,
  constraint document_links_unique unique (tenant_id, document_id, entity_type, entity_id, link_role)
);

create index if not exists document_links_entity_idx
  on docs.document_links(tenant_id, entity_type, entity_id);
create index if not exists document_links_document_idx
  on docs.document_links(tenant_id, document_id);

create or replace function docs.validate_document_entity_link()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, docs, core, hr, parties
as $$
declare
  v_doc_employee_id uuid;
  v_doc_employment_id uuid;
  v_doc_company_id uuid;
  v_employment_employee_id uuid;
  v_employment_company_id uuid;
begin
  select d.employee_id, d.employment_id, d.company_id
    into v_doc_employee_id, v_doc_employment_id, v_doc_company_id
  from docs.documents d
  where d.tenant_id = new.tenant_id and d.id = new.document_id;

  if not found then
    raise exception 'Document was not found in this tenant' using errcode = '23503';
  end if;

  if new.entity_type = 'employee' then
    if not exists (
      select 1 from hr.employees e
      where e.tenant_id = new.tenant_id and e.id = new.entity_id
    ) then
      raise exception 'Employee link target was not found in this tenant' using errcode = '23503';
    end if;
    if v_doc_employee_id is not null and v_doc_employee_id <> new.entity_id then
      raise exception 'Employee link does not match the document employee' using errcode = '23514';
    end if;
  elsif new.entity_type = 'employment' then
    select em.employee_id, em.company_id
      into v_employment_employee_id, v_employment_company_id
    from hr.employments em
    where em.tenant_id = new.tenant_id and em.id = new.entity_id;
    if not found then
      raise exception 'Employment link target was not found in this tenant' using errcode = '23503';
    end if;
    if v_doc_employment_id is not null and v_doc_employment_id <> new.entity_id then
      raise exception 'Employment link does not match the document employment' using errcode = '23514';
    end if;
    if v_doc_employee_id is not null and v_doc_employee_id <> v_employment_employee_id then
      raise exception 'Employment link belongs to another employee' using errcode = '23514';
    end if;
    if v_doc_company_id is not null and v_doc_company_id <> v_employment_company_id then
      raise exception 'Employment link belongs to another company' using errcode = '23514';
    end if;
  elsif new.entity_type = 'company' then
    if not exists (
      select 1 from core.companies c
      where c.tenant_id = new.tenant_id and c.id = new.entity_id
    ) then
      raise exception 'Company link target was not found in this tenant' using errcode = '23503';
    end if;
    if v_doc_company_id is not null and v_doc_company_id <> new.entity_id then
      raise exception 'Company link does not match the document company' using errcode = '23514';
    end if;
  elsif new.entity_type = 'party' then
    if not exists (
      select 1 from parties.parties p
      where p.tenant_id = new.tenant_id and p.id = new.entity_id
    ) then
      raise exception 'Party link target was not found in this tenant' using errcode = '23503';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function docs.validate_document_entity_link() from public, anon, authenticated;
drop trigger if exists document_links_validate_target on docs.document_links;
create trigger document_links_validate_target
before insert or update of tenant_id, document_id, entity_type, entity_id
on docs.document_links
for each row execute function docs.validate_document_entity_link();

alter table docs.document_links enable row level security;
revoke all on docs.document_links from public, anon, authenticated;
grant all on docs.document_links to service_role;

-- A job description belongs to a position/role, not inherently to one employee.
update docs.document_types
set requires_employee = false
where tenant_id is null and code = 'job_description';
