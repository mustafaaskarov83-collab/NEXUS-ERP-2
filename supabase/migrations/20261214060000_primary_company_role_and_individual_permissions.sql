-- NEXUS ERP 2.0: one primary company role + scoped individual permissions.
-- Group and organizational-unit roles remain separate scopes.
create table if not exists core.user_permission_grants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references core.tenants(id) on delete restrict,
  tenant_membership_id uuid not null,
  company_id uuid not null,
  permission_id uuid not null references core.permissions(id) on delete restrict,
  status text not null default 'active' check (status in ('active','revoked')),
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  assigned_by_user_id uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by_user_id uuid,
  constraint user_permission_grants_membership_fk foreign key (tenant_id,tenant_membership_id) references core.tenant_memberships(tenant_id,id) on delete restrict,
  constraint user_permission_grants_company_fk foreign key (tenant_id,company_id) references core.companies(tenant_id,id) on delete restrict,
  constraint user_permission_grants_validity_check check (valid_until is null or valid_until > valid_from)
);
create unique index if not exists user_permission_grants_one_active on core.user_permission_grants(tenant_id,tenant_membership_id,company_id,permission_id) where status='active';
create index if not exists user_permission_grants_lookup on core.user_permission_grants(tenant_id,tenant_membership_id,company_id,status,valid_from,valid_until);
alter table core.user_permission_grants enable row level security;
revoke all on core.user_permission_grants from public,anon,authenticated;
grant all on core.user_permission_grants to service_role;

drop index if exists core.role_assignments_one_active_company_role;
create unique index role_assignments_one_active_company_role on core.role_assignments(tenant_id,tenant_membership_id,company_id) where status='active' and scope_type='company' and company_id is not null;

do $migration$
declare v_def text;
v_old text := $old$  insert into core.role_assignments
    (tenant_id, role_id, tenant_membership_id, scope_type, company_id,
     organizational_unit_id, status, valid_from, assigned_by_user_id)
  values
    (p_tenant_id, v_role_id, v_membership_id, 'company', p_company_id,
     null, 'active', now(), p_actor_user_id)
  returning id into v_assignment_id;$old$;
v_new text := $new$  update core.role_assignments
     set status='revoked', valid_until=now(), revoked_at=now(), revoked_by_user_id=p_actor_user_id
   where tenant_id=p_tenant_id and tenant_membership_id=v_membership_id
     and scope_type='company' and company_id=p_company_id and organizational_unit_id is null
     and status='active' and valid_from<=now() and (valid_until is null or valid_until>now())
     and role_id<>v_role_id;

  insert into core.role_assignments
    (tenant_id,role_id,tenant_membership_id,scope_type,company_id,organizational_unit_id,status,valid_from,assigned_by_user_id)
  values (p_tenant_id,v_role_id,v_membership_id,'company',p_company_id,null,'active',now(),p_actor_user_id)
  returning id into v_assignment_id;

  insert into audit.audit_events
    (tenant_id,actor_user_id,event_type,module_code,entity_schema,entity_table,entity_id,occurred_at,details)
  values (p_tenant_id,p_actor_user_id,'company.role_changed','core','core','role_assignments',v_assignment_id::text,now(),
    jsonb_build_object('company_id',p_company_id,'user_id',p_user_id,'new_role_code',trim(p_role_code),'replaced_previous_role',true));$new$;
begin
 select pg_get_functiondef('public.nexus_assign_company_role(uuid,uuid,uuid,text,uuid)'::regprocedure) into v_def;
 if position(v_old in v_def)=0 then raise exception 'Expected role assignment insert block not found'; end if;
 execute replace(v_def,v_old,v_new);
end $migration$;

do $migration$
declare v_def text;
v_new text := $grant$and (
 exists(select 1 from role_grant)
 or exists(
   select 1 from eligible_actor ea
   join core.user_permission_grants upg on upg.tenant_id=p_tenant_id
    and upg.tenant_membership_id=ea.tenant_membership_id and upg.company_id=p_company_id
    and upg.status='active' and upg.valid_from<=now() and (upg.valid_until is null or upg.valid_until>now())
   join core.permissions perm on perm.id=upg.permission_id and perm.code=p_permission_code and perm.status='active'
   where p_company_id is not null
 )
);$grant$;
begin
 select pg_get_functiondef('core.has_permission(uuid,text,uuid,uuid)'::regprocedure) into v_def;
 if v_def !~ 'and exists[[:space:]]*[(]select 1 from role_grant[)];' then raise exception 'Expected core.has_permission return expression not found'; end if;
 execute regexp_replace(v_def,'and exists[[:space:]]*[(]select 1 from role_grant[)];',v_new);
 select pg_get_functiondef('hr.actor_has_permission(uuid,uuid,text,uuid,uuid)'::regprocedure) into v_def;
 if v_def !~ 'and exists[[:space:]]*[(]select 1 from role_grant[)];' then raise exception 'Expected hr.actor_has_permission return expression not found'; end if;
 execute regexp_replace(v_def,'and exists[[:space:]]*[(]select 1 from role_grant[)];',v_new);
end $migration$;

comment on table core.user_permission_grants is 'Explicit additional permissions for a user in one company, separate from the single primary company role.';
