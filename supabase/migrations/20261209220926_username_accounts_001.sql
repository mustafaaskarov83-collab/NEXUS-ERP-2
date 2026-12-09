create table if not exists core.user_login_aliases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references core.tenants(id) on delete restrict,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  login_name text not null,
  auth_email text not null unique,
  status text not null default 'active' check (status in ('active','blocked')),
  must_change_password boolean not null default true,
  created_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_login_aliases_login_name_format check (login_name = lower(login_name) and login_name ~ '^[a-z0-9][a-z0-9._-]{2,31}$'),
  constraint user_login_aliases_auth_email_format check (auth_email = login_name || '@accounts.nexus.invalid')
);
create unique index if not exists user_login_aliases_login_name_uq on core.user_login_aliases (login_name);
alter table core.user_login_aliases enable row level security;
alter table core.user_login_aliases force row level security;
revoke all on table core.user_login_aliases from public, anon, authenticated;
grant all on table core.user_login_aliases to service_role;

create or replace function public.nexus_register_username_group_user(
  p_tenant_id uuid,p_user_id uuid,p_login_name text,p_auth_email text,
  p_display_name text,p_company_id uuid,p_role_code text,p_actor_user_id uuid
) returns uuid language plpgsql security definer
set search_path = pg_catalog, core, auth
as $function$
declare v_membership_id uuid; v_role_id uuid;
begin
  if p_tenant_id is null or p_user_id is null or p_actor_user_id is null or p_company_id is null or p_login_name is null or p_auth_email is null then
    raise exception 'Required account fields are missing' using errcode = '22023';
  end if;
  if p_login_name <> lower(p_login_name) or p_login_name !~ '^[a-z0-9][a-z0-9._-]{2,31}$' or p_auth_email <> p_login_name || '@accounts.nexus.invalid' then
    raise exception 'Invalid login alias' using errcode = '22023';
  end if;
  if p_role_code not in ('employee','company_admin') then raise exception 'Unsupported company role' using errcode = '22023'; end if;
  if not exists (
    select 1 from core.tenant_memberships tm
    join core.role_assignments ra on ra.tenant_id=tm.tenant_id and ra.tenant_membership_id=tm.id
      and ra.scope_type='tenant' and ra.company_id is null and ra.organizational_unit_id is null
      and ra.status='active' and ra.valid_from<=now() and (ra.valid_until is null or ra.valid_until>now())
    join core.roles r on r.id=ra.role_id and r.tenant_id=ra.tenant_id and r.status='active'
    join core.role_permissions rp on rp.tenant_id=r.tenant_id and rp.role_id=r.id
    join core.permissions p on p.id=rp.permission_id and p.code='core.users.manage' and p.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id and tm.status='active' and (tm.ended_at is null or tm.ended_at>now())
  ) then raise exception 'Group-level user management permission required' using errcode = '42501'; end if;
  if exists (select 1 from core.access_revocations ar where ar.tenant_id=p_tenant_id and ar.user_id=p_actor_user_id and ar.scope_type='tenant' and ar.status='active' and (ar.expires_at is null or ar.expires_at>now())) then
    raise exception 'Actor access is revoked' using errcode = '42501';
  end if;
  if not exists (select 1 from core.companies c where c.id=p_company_id and c.tenant_id=p_tenant_id and c.status='active') then
    raise exception 'Active company in this group is required' using errcode = '22023';
  end if;
  select r.id into v_role_id from core.roles r where r.tenant_id=p_tenant_id and r.code=p_role_code and r.scope_type='company' and r.status='active';
  if v_role_id is null then raise exception 'Requested company role is unavailable' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users where id=p_user_id) or not exists (select 1 from core.user_profiles where user_id=p_user_id) then
    raise exception 'Auth user profile is missing' using errcode = '23503';
  end if;
  insert into core.tenant_memberships (tenant_id,user_id,status,joined_at) values (p_tenant_id,p_user_id,'active',now()) returning id into v_membership_id;
  insert into core.company_memberships (tenant_id,company_id,tenant_membership_id,user_id,status,joined_at)
    values (p_tenant_id,p_company_id,v_membership_id,p_user_id,'active',now());
  insert into core.role_assignments (tenant_id,role_id,tenant_membership_id,scope_type,company_id,organizational_unit_id,status,valid_from,assigned_by_user_id)
    values (p_tenant_id,v_role_id,v_membership_id,'company',p_company_id,null,'active',now(),p_actor_user_id);
  insert into core.user_login_aliases (tenant_id,user_id,login_name,auth_email,status,must_change_password,created_by_user_id)
    values (p_tenant_id,p_user_id,p_login_name,p_auth_email,'active',true,p_actor_user_id);
  update core.user_profiles set display_name=nullif(trim(p_display_name),''),updated_at=now() where user_id=p_user_id;
  return v_membership_id;
end;
$function$;
revoke all on function public.nexus_register_username_group_user(uuid,uuid,text,text,text,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.nexus_register_username_group_user(uuid,uuid,text,text,text,uuid,text,uuid) to service_role;
