create or replace function core.activate_confirmed_group_memberships()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, core, audit
as $function$
begin
  with activated as (
    update core.tenant_memberships tm
       set status = 'active',
           joined_at = coalesce(tm.joined_at, now()),
           ended_at = null
     where tm.user_id = new.id
       and tm.status = 'invited'
    returning tm.id, tm.tenant_id
  )
  insert into audit.audit_events
    (tenant_id, actor_user_id, event_type, module_code, entity_schema,
     entity_table, entity_id, occurred_at, details)
  select a.tenant_id, new.id, 'group.member_activated', 'core', 'core',
         'tenant_memberships', a.id::text, now(),
         jsonb_build_object('activation_source', 'email_confirmation');
  return new;
end;
$function$;

drop trigger if exists on_auth_email_confirmed_activate_group_memberships on auth.users;

create trigger on_auth_email_confirmed_activate_group_memberships
after update of email_confirmed_at on auth.users
for each row
when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
execute function core.activate_confirmed_group_memberships();

with activated as (
  update core.tenant_memberships tm
     set status = 'active',
         joined_at = coalesce(tm.joined_at, now()),
         ended_at = null
    from auth.users au
   where au.id = tm.user_id
     and au.email_confirmed_at is not null
     and tm.status = 'invited'
  returning tm.id, tm.tenant_id, tm.user_id
)
insert into audit.audit_events
  (tenant_id, actor_user_id, event_type, module_code, entity_schema,
   entity_table, entity_id, occurred_at, details)
select a.tenant_id, a.user_id, 'group.member_activated', 'core', 'core',
       'tenant_memberships', a.id::text, now(),
       jsonb_build_object('activation_source', 'email_confirmation_backfill')
from activated a;
