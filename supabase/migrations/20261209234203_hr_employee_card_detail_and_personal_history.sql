-- Employee card detail, restricted personal-data access, and immutable change history.
create table if not exists hr.employee_personal_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null references hr.employees(id),
  event_type text not null default 'personal_data_updated' check (event_type = 'personal_data_updated'),
  previous_values jsonb not null,
  new_values jsonb not null,
  reason text,
  recorded_by_user_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists employee_personal_events_employee_idx
  on hr.employee_personal_events (tenant_id, employee_id, created_at desc);
alter table hr.employee_personal_events enable row level security;
alter table hr.employee_personal_events force row level security;
revoke all on hr.employee_personal_events from public, anon, authenticated;
grant all on hr.employee_personal_events to service_role;

CREATE OR REPLACE FUNCTION hr.actor_has_tenant_permission(p_tenant_id uuid, p_actor_user_id uuid, p_permission_code text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core'
AS $function$
  select exists (
    select 1
    from core.tenant_memberships tm
    join core.user_profiles up on up.user_id=tm.user_id and up.status='active'
    join core.tenants t on t.id=tm.tenant_id and t.status='active'
    join core.role_assignments ra on ra.tenant_id=tm.tenant_id and ra.tenant_membership_id=tm.id
    join core.roles r on r.tenant_id=ra.tenant_id and r.id=ra.role_id and r.status='active'
    join core.role_permissions rp on rp.tenant_id=r.tenant_id and rp.role_id=r.id
    join core.permissions perm on perm.id=rp.permission_id and perm.code=p_permission_code and perm.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id
      and tm.status='active' and (tm.ended_at is null or tm.ended_at>now())
      and ra.status='active' and ra.valid_from<=now()
      and (ra.valid_until is null or ra.valid_until>now())
      and ra.scope_type='tenant' and ra.company_id is null and ra.organizational_unit_id is null
      and r.scope_type='tenant'
      and not exists (
        select 1 from core.access_revocations ar
        where ar.tenant_id=p_tenant_id and ar.user_id=p_actor_user_id
          and ar.status='active' and (ar.expires_at is null or ar.expires_at>now())
          and ar.scope_type='tenant'
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.nexus_hr_get_employee_card(p_tenant_id uuid, p_actor_user_id uuid, p_employee_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core', 'parties', 'hr', 'public'
AS $function$
declare v_result jsonb;
begin
  if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.employees.read') then
    raise exception 'Insufficient permission to view the full employee card' using errcode='42501';
  end if;
  select jsonb_build_object(
    'id',e.id,'tenant_id',e.tenant_id,'employee_number',e.employee_number,
    'status',e.status,'notes',e.notes,'created_at',e.created_at,'updated_at',e.updated_at,
    'person',jsonb_build_object(
      'party_id',pe.party_id,'family_name',pe.family_name,'given_name',pe.given_name,
      'middle_name',pe.middle_name,'birth_date',pe.birth_date,'tax_id',pe.tax_id,
      'id_document_type',pe.id_document_type,'id_document_series',pe.id_document_series,
      'id_document_number',pe.id_document_number,'id_document_issuer',pe.id_document_issuer,
      'id_document_issue_date',pe.id_document_issue_date,'phone_primary',pe.phone_primary,
      'phone_additional',pe.phone_additional,'email',pe.email,
      'registration_address',pe.registration_address,'actual_address',pe.actual_address,
      'gender',pe.gender,'photo_storage_path',pe.photo_storage_path
    ),
    'employments',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',em.id,'company_id',em.company_id,'company_name',cp.display_name,
        'organizational_unit_id',em.organizational_unit_id,
        'organizational_unit_name',(select ou.name from core.organizational_units ou where ou.tenant_id=em.tenant_id and ou.id=em.organizational_unit_id),
        'position_id',em.position_id,
        'position_name',(select pos.name from hr.positions pos where pos.tenant_id=em.tenant_id and pos.id=em.position_id),
        'employment_type',em.employment_type,'status',em.status,
        'start_date',em.start_date,'end_date',em.end_date
      ) order by em.start_date desc)
      from hr.employments em
      join core.companies co on co.tenant_id=em.tenant_id and co.id=em.company_id
      join parties.parties cp on cp.tenant_id=co.tenant_id and cp.id=co.party_id
      where em.tenant_id=e.tenant_id and em.employee_id=e.id
    ),'[]'::jsonb),
    'personal_history',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',ev.id,'previous_values',ev.previous_values,'new_values',ev.new_values,
        'reason',ev.reason,'recorded_by_user_id',ev.recorded_by_user_id,'created_at',ev.created_at
      ) order by ev.created_at desc)
      from hr.employee_personal_events ev
      where ev.tenant_id=e.tenant_id and ev.employee_id=e.id
    ),'[]'::jsonb)
  ) into v_result
  from hr.employees e
  join parties.persons pe on pe.tenant_id=e.tenant_id and pe.party_id=e.person_party_id
  where e.tenant_id=p_tenant_id and e.id=p_employee_id;
  if v_result is null then raise exception 'Employee not found' using errcode='P0002'; end if;
  return jsonb_build_object('success',true,'employee',v_result);
end;
$function$;

CREATE OR REPLACE FUNCTION public.nexus_hr_update_employee_card(p_tenant_id uuid, p_actor_user_id uuid, p_employee_id uuid, p_personal_data jsonb, p_notes text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core', 'parties', 'hr', 'public'
AS $function$
declare
  v_party_id uuid; v_old jsonb; v_new jsonb;
  v_changed_old jsonb := '{}'::jsonb; v_changed_new jsonb := '{}'::jsonb;
  v_key text; v_changed_fields jsonb;
  v_allowed text[] := array['family_name','given_name','middle_name','birth_date','tax_id','id_document_type','id_document_series','id_document_number','id_document_issuer','id_document_issue_date','phone_primary','phone_additional','email','registration_address','actual_address','gender'];
begin
  if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.employees.update') then
    raise exception 'Insufficient permission to update the full employee card' using errcode='42501';
  end if;
  if p_personal_data is null or jsonb_typeof(p_personal_data)<>'object' then
    raise exception 'Personal data object is required' using errcode='22023';
  end if;
  for v_key in select jsonb_object_keys(p_personal_data) loop
    if not (v_key = any(v_allowed)) then raise exception 'Unsupported personal data field: %',v_key using errcode='22023'; end if;
  end loop;
  select e.person_party_id,jsonb_build_object(
    'family_name',pe.family_name,'given_name',pe.given_name,'middle_name',pe.middle_name,
    'birth_date',pe.birth_date,'tax_id',pe.tax_id,'id_document_type',pe.id_document_type,
    'id_document_series',pe.id_document_series,'id_document_number',pe.id_document_number,
    'id_document_issuer',pe.id_document_issuer,'id_document_issue_date',pe.id_document_issue_date,
    'phone_primary',pe.phone_primary,'phone_additional',pe.phone_additional,'email',pe.email,
    'registration_address',pe.registration_address,'actual_address',pe.actual_address,'gender',pe.gender
  ) into v_party_id,v_old
  from hr.employees e join parties.persons pe on pe.tenant_id=e.tenant_id and pe.party_id=e.person_party_id
  where e.tenant_id=p_tenant_id and e.id=p_employee_id for update of e,pe;
  if v_party_id is null then raise exception 'Employee not found' using errcode='P0002'; end if;
  update parties.persons set
    family_name=coalesce(nullif(btrim(p_personal_data->>'family_name'),''),family_name),
    given_name=coalesce(nullif(btrim(p_personal_data->>'given_name'),''),given_name),
    middle_name=case when p_personal_data ? 'middle_name' then nullif(btrim(p_personal_data->>'middle_name'),'') else middle_name end,
    birth_date=case when p_personal_data ? 'birth_date' then nullif(p_personal_data->>'birth_date','')::date else birth_date end,
    tax_id=case when p_personal_data ? 'tax_id' then nullif(btrim(p_personal_data->>'tax_id'),'') else tax_id end,
    id_document_type=case when p_personal_data ? 'id_document_type' then nullif(btrim(p_personal_data->>'id_document_type'),'') else id_document_type end,
    id_document_series=case when p_personal_data ? 'id_document_series' then nullif(btrim(p_personal_data->>'id_document_series'),'') else id_document_series end,
    id_document_number=case when p_personal_data ? 'id_document_number' then nullif(btrim(p_personal_data->>'id_document_number'),'') else id_document_number end,
    id_document_issuer=case when p_personal_data ? 'id_document_issuer' then nullif(btrim(p_personal_data->>'id_document_issuer'),'') else id_document_issuer end,
    id_document_issue_date=case when p_personal_data ? 'id_document_issue_date' then nullif(p_personal_data->>'id_document_issue_date','')::date else id_document_issue_date end,
    phone_primary=case when p_personal_data ? 'phone_primary' then nullif(btrim(p_personal_data->>'phone_primary'),'') else phone_primary end,
    phone_additional=case when p_personal_data ? 'phone_additional' then nullif(btrim(p_personal_data->>'phone_additional'),'') else phone_additional end,
    email=case when p_personal_data ? 'email' then nullif(btrim(p_personal_data->>'email'),'') else email end,
    registration_address=case when p_personal_data ? 'registration_address' then nullif(btrim(p_personal_data->>'registration_address'),'') else registration_address end,
    actual_address=case when p_personal_data ? 'actual_address' then nullif(btrim(p_personal_data->>'actual_address'),'') else actual_address end,
    gender=case when p_personal_data ? 'gender' then nullif(btrim(p_personal_data->>'gender'),'') else gender end
  where tenant_id=p_tenant_id and party_id=v_party_id;
  update parties.parties pa set display_name=concat_ws(' ',
    (select pe.family_name from parties.persons pe where pe.tenant_id=p_tenant_id and pe.party_id=v_party_id),
    (select pe.given_name from parties.persons pe where pe.tenant_id=p_tenant_id and pe.party_id=v_party_id),
    (select pe.middle_name from parties.persons pe where pe.tenant_id=p_tenant_id and pe.party_id=v_party_id)
  ),updated_at=now() where pa.tenant_id=p_tenant_id and pa.id=v_party_id;
  select jsonb_build_object(
    'family_name',family_name,'given_name',given_name,'middle_name',middle_name,'birth_date',birth_date,
    'tax_id',tax_id,'id_document_type',id_document_type,'id_document_series',id_document_series,
    'id_document_number',id_document_number,'id_document_issuer',id_document_issuer,
    'id_document_issue_date',id_document_issue_date,'phone_primary',phone_primary,
    'phone_additional',phone_additional,'email',email,'registration_address',registration_address,
    'actual_address',actual_address,'gender',gender
  ) into v_new from parties.persons where tenant_id=p_tenant_id and party_id=v_party_id;
  foreach v_key in array v_allowed loop
    if (v_old->v_key) is distinct from (v_new->v_key) then
      v_changed_old := v_changed_old || jsonb_build_object(v_key,v_old->v_key);
      v_changed_new := v_changed_new || jsonb_build_object(v_key,v_new->v_key);
    end if;
  end loop;
  if v_changed_new <> '{}'::jsonb then
    insert into hr.employee_personal_events(tenant_id,employee_id,previous_values,new_values,reason,recorded_by_user_id)
    values(p_tenant_id,p_employee_id,v_changed_old,v_changed_new,nullif(btrim(p_reason),''),p_actor_user_id);
  end if;
  update hr.employees set notes=p_notes,updated_at=now() where tenant_id=p_tenant_id and id=p_employee_id;
  select coalesce(jsonb_agg(field),'[]'::jsonb) into v_changed_fields
  from jsonb_object_keys(v_changed_new) as keys(field);
  return jsonb_build_object('success',true,'changed_fields',v_changed_fields);
end;
$function$;

revoke all on function hr.actor_has_tenant_permission(uuid,uuid,text) from public, anon, authenticated;
grant execute on function hr.actor_has_tenant_permission(uuid,uuid,text) to service_role;
revoke all on function public.nexus_hr_get_employee_card(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.nexus_hr_get_employee_card(uuid,uuid,uuid) to service_role;
revoke all on function public.nexus_hr_update_employee_card(uuid,uuid,uuid,jsonb,text,text) from public, anon, authenticated;
grant execute on function public.nexus_hr_update_employee_card(uuid,uuid,uuid,jsonb,text,text) to service_role;
