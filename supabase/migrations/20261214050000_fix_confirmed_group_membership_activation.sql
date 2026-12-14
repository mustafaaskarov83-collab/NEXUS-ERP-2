-- Fix activation of invited group memberships after Auth email confirmation.
-- The previous trigger referenced the CTE alias without declaring it in FROM,
-- causing Supabase Auth user creation with email_confirm=true to fail.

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
         jsonb_build_object('activation_source', 'email_confirmation')
  from activated a;

  return new;
end;
$function$;
