-- Public RPC gateway for Edge Functions.
-- The docs schema remains unexposed to browser clients; only service_role can call these wrappers.

create or replace function public.nexus_documents_list_types(
  p_tenant_id uuid,p_actor_user_id uuid,p_company_id uuid default null
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_list_document_types(p_tenant_id,p_actor_user_id,p_company_id); $$;

create or replace function public.nexus_documents_list(
  p_tenant_id uuid,p_actor_user_id uuid,p_company_id uuid default null,
  p_employee_id uuid default null,p_search text default null,
  p_limit integer default 50,p_offset integer default 0
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_list_documents(p_tenant_id,p_actor_user_id,p_company_id,p_employee_id,p_search,p_limit,p_offset); $$;

create or replace function public.nexus_documents_get(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_id uuid
) returns jsonb language sql stable security definer
set search_path=pg_catalog,docs
as $$ select docs.api_get_document(p_tenant_id,p_actor_user_id,p_document_id); $$;

create or replace function public.nexus_documents_create(
  p_tenant_id uuid,p_actor_user_id uuid,p_company_id uuid,p_type_code text,p_title text,
  p_employee_id uuid default null,p_employment_id uuid default null,
  p_document_number text default null,p_issue_date date default null,
  p_effective_date date default null,p_expiry_date date default null,
  p_metadata jsonb default '{}'::jsonb
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_create_document(
  p_tenant_id,p_actor_user_id,p_company_id,p_type_code,p_title,p_employee_id,p_employment_id,
  p_document_number,p_issue_date,p_effective_date,p_expiry_date,p_metadata
); $$;

create or replace function public.nexus_documents_update(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_id uuid,p_title text,
  p_document_number text,p_issue_date date,p_effective_date date,p_expiry_date date,p_metadata jsonb
) returns jsonb language sql security definer
set search_path=pg_catalog,docs
as $$ select docs.api_update_document(
  p_tenant_id,p_actor_user_id,p_document_id,p_title,p_document_number,
  p_issue_date,p_effective_date,p_expiry_date,p_metadata
); $$;

revoke all on function public.nexus_documents_list_types(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_documents_list(uuid,uuid,uuid,uuid,text,integer,integer) from public,anon,authenticated;
revoke all on function public.nexus_documents_get(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.nexus_documents_create(uuid,uuid,uuid,text,text,uuid,uuid,text,date,date,date,jsonb) from public,anon,authenticated;
revoke all on function public.nexus_documents_update(uuid,uuid,uuid,text,text,date,date,date,jsonb) from public,anon,authenticated;

grant execute on function public.nexus_documents_list_types(uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_documents_list(uuid,uuid,uuid,uuid,text,integer,integer) to service_role;
grant execute on function public.nexus_documents_get(uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_documents_create(uuid,uuid,uuid,text,text,uuid,uuid,text,date,date,date,jsonb) to service_role;
grant execute on function public.nexus_documents_update(uuid,uuid,uuid,text,text,date,date,date,jsonb) to service_role;
