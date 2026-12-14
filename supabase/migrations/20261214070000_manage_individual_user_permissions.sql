-- Manage additional user permissions within a company.
create or replace function public.nexus_manage_user_permission(
  p_tenant_id uuid,p_user_id uuid,p_company_id uuid,p_permission_code text,p_action text,p_actor_user_id uuid
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, core, hr, audit
as $function$
declare v_membership_id uuid; v_permission_id uuid; v_grant_id uuid; v_rows jsonb;
begin
  if p_tenant_id is null or p_user_id is null or p_company_id is null or p_actor_user_id is null
     or p_action not in ('list','grant','revoke') then
    raise exception 'Некорректные параметры управления разрешениями.' using errcode='22023';
  end if;
  if not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'core.users.manage',p_company_id,null) then
    raise exception 'Недостаточно прав для управления разрешениями.' using errcode='42501';
  end if;
  select tm.id into v_membership_id
  from core.tenant_memberships tm
  join core.user_profiles up on up.user_id=tm.user_id and up.status='active'
  join core.company_memberships cm on cm.tenant_id=tm.tenant_id and cm.tenant_membership_id=tm.id
    and cm.user_id=tm.user_id and cm.company_id=p_company_id and cm.status='active'
    and (cm.ended_at is null or cm.ended_at>now())
  where tm.tenant_id=p_tenant_id and tm.user_id=p_user_id
    and tm.status='active' and (tm.ended_at is null or tm.ended_at>now()) limit 1;
  if v_membership_id is null then
    raise exception 'У пользователя нет действующего доступа к этой компании.' using errcode='22023';
  end if;
  if p_action='list' then
    select coalesce(jsonb_agg(jsonb_build_object('code',perm.code,'description',perm.description,
      'is_sensitive',perm.is_sensitive,'granted',upg.id is not null,'grant_id',upg.id,
      'valid_from',upg.valid_from,'valid_until',upg.valid_until) order by perm.module_code,perm.code),'[]'::jsonb)
    into v_rows
    from core.permissions perm
    left join lateral (
      select g.id,g.valid_from,g.valid_until from core.user_permission_grants g
      where g.tenant_id=p_tenant_id and g.tenant_membership_id=v_membership_id
        and g.company_id=p_company_id and g.permission_id=perm.id and g.status='active'
        and g.valid_from<=now() and (g.valid_until is null or g.valid_until>now())
      order by g.created_at desc limit 1
    ) upg on true
    where perm.status='active' and perm.module_code <> 'core' and perm.code <> 'core.users.manage';
    return jsonb_build_object('success',true,'permissions',v_rows);
  end if;
  select id into v_permission_id from core.permissions
  where code=trim(p_permission_code) and status='active' and module_code <> 'core' and code <> 'core.users.manage';
  if v_permission_id is null then
    raise exception 'Разрешение не найдено или не может назначаться отдельно.' using errcode='22023';
  end if;
  if p_action='grant' then
    insert into core.user_permission_grants
      (tenant_id,tenant_membership_id,company_id,permission_id,status,valid_from,assigned_by_user_id)
    values (p_tenant_id,v_membership_id,p_company_id,v_permission_id,'active',now(),p_actor_user_id)
    on conflict (tenant_id,tenant_membership_id,company_id,permission_id) where status='active' do nothing
    returning id into v_grant_id;
  else
    update core.user_permission_grants set status='revoked',revoked_at=now(),revoked_by_user_id=p_actor_user_id
    where tenant_id=p_tenant_id and tenant_membership_id=v_membership_id and company_id=p_company_id
      and permission_id=v_permission_id and status='active' and valid_from<=now()
      and (valid_until is null or valid_until>now()) returning id into v_grant_id;
  end if;
  if v_grant_id is not null then
    insert into audit.audit_events
      (tenant_id,actor_user_id,event_type,module_code,entity_schema,entity_table,entity_id,occurred_at,details)
    values (p_tenant_id,p_actor_user_id,
      case when p_action='grant' then 'user.permission_granted' else 'user.permission_revoked' end,
      'core','core','user_permission_grants',v_grant_id::text,now(),
      jsonb_build_object('user_id',p_user_id,'company_id',p_company_id,'permission_code',trim(p_permission_code)));
  end if;
  return jsonb_build_object('success',true,'changed',v_grant_id is not null);
end;
$function$;
revoke all on function public.nexus_manage_user_permission(uuid,uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.nexus_manage_user_permission(uuid,uuid,uuid,text,text,uuid) to service_role;
