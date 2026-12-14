create or replace function public.nexus_get_user_context(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, core, parties
as $function$
  select jsonb_build_object(
    'user_id', p_user_id,
    'profile', (
      select jsonb_build_object('display_name', up.display_name, 'status', up.status)
      from core.user_profiles up
      where up.user_id = p_user_id
        and up.status = 'active'
        and not exists (
          select 1 from core.user_login_aliases ula
          where ula.user_id = p_user_id and ula.status = 'blocked'
        )
    ),
    'tenants', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', t.id, 'name', t.name, 'code', t.code, 'status', t.status,
          'companies', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', c.id, 'name', p.display_name, 'code', c.code, 'is_primary', c.is_primary
            ) order by c.is_primary desc, p.display_name)
            from core.company_memberships cm
            join core.companies c on c.id = cm.company_id
            join parties.parties p on p.id = c.party_id
            where cm.tenant_membership_id = tm.id
              and cm.status = 'active'
              and c.status = 'active'
              and not exists (
                select 1 from core.access_revocations ar
                where ar.tenant_id = tm.tenant_id and ar.user_id = p_user_id
                  and ar.status = 'active' and (ar.expires_at is null or ar.expires_at > now())
                  and (ar.scope_type = 'tenant' or (ar.scope_type = 'company' and ar.company_id = c.id))
              )
          ), '[]'::jsonb)
        ) order by t.name
      )
      from core.tenant_memberships tm
      join core.tenants t on t.id = tm.tenant_id
      where tm.user_id = p_user_id and tm.status = 'active' and t.status = 'active'
        and not exists (
          select 1 from core.user_login_aliases ula
          where ula.user_id = p_user_id and ula.status = 'blocked'
        )
        and not exists (
          select 1 from core.access_revocations ar
          where ar.tenant_id = tm.tenant_id and ar.user_id = p_user_id
            and ar.scope_type = 'tenant' and ar.status = 'active'
            and (ar.expires_at is null or ar.expires_at > now())
        )
    ), '[]'::jsonb)
  );
$function$;

create or replace function public.nexus_manage_user_access(
  p_tenant_id uuid, p_user_id uuid, p_company_id uuid,
  p_action text, p_reason text, p_actor_user_id uuid
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, core, audit
as $function$
declare
  v_authorized boolean := false;
  v_revocation_id uuid;
  v_scope text;
  v_company uuid;
begin
  if p_tenant_id is null or p_user_id is null or p_actor_user_id is null
     or p_action not in ('block_group','unblock_group','revoke_company','restore_company')
     or nullif(trim(p_reason),'') is null then
    raise exception 'Required access-management parameters are missing' using errcode='22023';
  end if;
  if p_user_id = p_actor_user_id then
    raise exception 'You cannot change your own access' using errcode='42501';
  end if;
  v_scope := case when p_action in ('block_group','unblock_group') then 'tenant' else 'company' end;
  v_company := case when v_scope='company' then p_company_id else null end;
  if v_scope='company' and v_company is null then
    raise exception 'Company is required for this action' using errcode='22023';
  end if;

  if not exists (
    select 1 from core.tenant_memberships tm
    join core.user_profiles up on up.user_id=tm.user_id and up.status='active'
    join core.tenants t on t.id=tm.tenant_id and t.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id
      and tm.status='active' and (tm.ended_at is null or tm.ended_at>now())
  ) then raise exception 'Active actor membership required' using errcode='42501'; end if;

  if exists (
    select 1 from core.access_revocations ar
    where ar.tenant_id=p_tenant_id and ar.user_id=p_actor_user_id
      and ar.status='active' and (ar.expires_at is null or ar.expires_at>now())
      and (ar.scope_type='tenant' or (ar.scope_type='company' and ar.company_id=v_company))
  ) then raise exception 'Actor access is revoked' using errcode='42501'; end if;

  select exists (
    select 1 from core.tenant_memberships tm
    join core.role_assignments ra on ra.tenant_membership_id=tm.id and ra.tenant_id=tm.tenant_id
      and ra.scope_type='tenant' and ra.company_id is null and ra.organizational_unit_id is null
      and ra.status='active' and ra.valid_from<=now() and (ra.valid_until is null or ra.valid_until>now())
    join core.roles r on r.id=ra.role_id and r.tenant_id=ra.tenant_id and r.scope_type='tenant' and r.status='active'
    join core.role_permissions rp on rp.role_id=r.id and rp.tenant_id=r.tenant_id
    join core.permissions p on p.id=rp.permission_id and p.code='core.users.manage' and p.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id and tm.status='active'
      and (tm.ended_at is null or tm.ended_at>now())
  ) into v_authorized;

  if not v_authorized and v_scope='company' then
    select exists (
      select 1 from core.tenant_memberships tm
      join core.company_memberships cm on cm.tenant_membership_id=tm.id and cm.tenant_id=tm.tenant_id
        and cm.user_id=tm.user_id and cm.company_id=v_company and cm.status='active'
        and (cm.ended_at is null or cm.ended_at>now())
      join core.role_assignments ra on ra.tenant_membership_id=tm.id and ra.tenant_id=tm.tenant_id
        and ra.scope_type='company' and ra.company_id=v_company and ra.status='active'
        and ra.valid_from<=now() and (ra.valid_until is null or ra.valid_until>now())
      join core.roles r on r.id=ra.role_id and r.tenant_id=ra.tenant_id and r.scope_type='company' and r.status='active'
      join core.role_permissions rp on rp.role_id=r.id and rp.tenant_id=r.tenant_id
      join core.permissions p on p.id=rp.permission_id and p.code='core.users.manage' and p.status='active'
      where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id and tm.status='active'
        and (tm.ended_at is null or tm.ended_at>now())
    ) into v_authorized;
  end if;
  if not v_authorized then raise exception 'Insufficient user-management permission' using errcode='42501'; end if;

  if not exists (
    select 1 from core.tenant_memberships tm
    where tm.tenant_id=p_tenant_id and tm.user_id=p_user_id
      and tm.status in ('active','invited') and (tm.ended_at is null or tm.ended_at>now())
  ) then raise exception 'Target user is not an active group member' using errcode='22023'; end if;

  if v_scope='company' and not exists (
    select 1 from core.companies c where c.tenant_id=p_tenant_id and c.id=v_company and c.status='active'
  ) then raise exception 'Company is not active in this group' using errcode='22023'; end if;

  if p_action in ('block_group','revoke_company') then
    if exists (select 1 from core.access_revocations ar where ar.tenant_id=p_tenant_id
      and ar.user_id=p_user_id and ar.scope_type=v_scope
      and ar.company_id is not distinct from v_company
      and ar.status='active' and (ar.expires_at is null or ar.expires_at>now())) then
      raise exception 'Access is already blocked for this scope' using errcode='23505';
    end if;
    insert into core.access_revocations(tenant_id,user_id,scope_type,company_id,reason,revoked_at,revoked_by_user_id,status)
    values(p_tenant_id,p_user_id,v_scope,v_company,left(trim(p_reason),500),now(),p_actor_user_id,'active')
    returning id into v_revocation_id;
    insert into core.access_revocation_events(tenant_id,revocation_id,event_type,actor_user_id,event_at,reason,details)
    values(p_tenant_id,v_revocation_id,'created',p_actor_user_id,now(),left(trim(p_reason),500),
      jsonb_build_object('action',p_action,'company_id',v_company));
    if p_action='block_group' then
      update core.user_login_aliases set status='blocked',updated_at=now()
      where tenant_id=p_tenant_id and user_id=p_user_id;
    end if;
  else
    select ar.id into v_revocation_id
    from core.access_revocations ar
    where ar.tenant_id=p_tenant_id and ar.user_id=p_user_id
      and ar.scope_type=v_scope and ar.company_id is not distinct from v_company
      and ar.status='active' and (ar.expires_at is null or ar.expires_at>now())
    order by ar.revoked_at desc limit 1 for update;
    if v_revocation_id is null then raise exception 'No active access block found' using errcode='22023'; end if;
    update core.access_revocations set status='lifted' where id=v_revocation_id;
    insert into core.access_revocation_events(tenant_id,revocation_id,event_type,actor_user_id,event_at,reason,details)
    values(p_tenant_id,v_revocation_id,'lifted',p_actor_user_id,now(),left(trim(p_reason),500),
      jsonb_build_object('action',p_action,'company_id',v_company));
    if p_action='unblock_group' then
      update core.user_login_aliases set status='active',updated_at=now()
      where tenant_id=p_tenant_id and user_id=p_user_id;
    end if;
  end if;

  insert into audit.audit_events(tenant_id,actor_user_id,event_type,module_code,entity_schema,entity_table,entity_id,occurred_at,details)
  values(p_tenant_id,p_actor_user_id,'user.access.'||p_action,'core','core','access_revocations',
    v_revocation_id::text,now(),jsonb_build_object('target_user_id',p_user_id,'scope_type',v_scope,'company_id',v_company,'reason',left(trim(p_reason),500)));

  return jsonb_build_object('success',true,'action',p_action,'revocation_id',v_revocation_id);
end;
$function$;

create or replace function public.nexus_get_user_access_history(
  p_tenant_id uuid,p_user_id uuid,p_actor_user_id uuid
) returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,core,parties
as $function$
declare v_allowed boolean;
begin
  select exists (
    select 1 from core.tenant_memberships tm
    join core.role_assignments ra on ra.tenant_membership_id=tm.id and ra.tenant_id=tm.tenant_id
    join core.roles r on r.id=ra.role_id and r.tenant_id=ra.tenant_id
    join core.role_permissions rp on rp.role_id=r.id and rp.tenant_id=r.tenant_id
    join core.permissions p on p.id=rp.permission_id and p.code='core.users.manage' and p.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id and tm.status='active'
      and ra.scope_type='tenant' and ra.status='active' and ra.valid_from<=now()
      and (ra.valid_until is null or ra.valid_until>now()) and r.status='active'
  ) into v_allowed;
  if not v_allowed then raise exception 'Group-level user-management permission required' using errcode='42501'; end if;
  if not exists(select 1 from core.tenant_memberships where tenant_id=p_tenant_id and user_id=p_user_id) then
    raise exception 'Target user not found' using errcode='22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'event_type',e.event_type,'event_at',e.event_at,'reason',e.reason,
      'scope_type',ar.scope_type,'company_id',ar.company_id,'actor_user_id',e.actor_user_id
    ) order by e.event_at desc)
    from core.access_revocation_events e
    join core.access_revocations ar on ar.tenant_id=e.tenant_id and ar.id=e.revocation_id
    where e.tenant_id=p_tenant_id and ar.user_id=p_user_id
  ),'[]'::jsonb);
end;
$function$;

revoke all on function public.nexus_manage_user_access(uuid,uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.nexus_manage_user_access(uuid,uuid,uuid,text,text,uuid) to service_role;
revoke all on function public.nexus_get_user_access_history(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.nexus_get_user_access_history(uuid,uuid,uuid) to service_role;
