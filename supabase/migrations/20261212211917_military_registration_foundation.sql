
create table if not exists hr.employee_military_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null references hr.employees(id) on delete cascade,
  registration_category text not null default 'unknown'
    check (registration_category in ('conscript','liable','reservist','excluded','not_applicable','needs_clarification','unknown')),
  registration_status text not null default 'unknown'
    check (registration_status in ('registered','removed','excluded','not_registered','needs_clarification','unknown')),
  registration_body text
    check (registration_body is null or registration_body in ('tcc','sbu','intelligence','other')),
  deferment_status text not null default 'unknown'
    check (deferment_status in ('none','active','expired','unknown')),
  deferment_valid_until date,
  reservation_status text not null default 'unknown'
    check (reservation_status in ('none','active','expired','unknown')),
  reservation_valid_until date,
  notes text check (notes is null or length(notes) <= 500),
  updated_by_user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id)
);

create table if not exists hr.employment_military_checks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employment_id uuid not null references hr.employments(id) on delete cascade,
  document_form text check (document_form is null or document_form in ('electronic','paper')),
  document_generated_at timestamptz,
  checked_at timestamptz,
  check_result text not null default 'not_checked'
    check (check_result in ('not_checked','verified','discrepancy','needs_followup','not_required')),
  check_method text
    check (check_method is null or check_method in ('qr_scan','registry_check','paper_review')),
  verified_by_user_id uuid,
  notes text check (notes is null or length(notes) <= 500),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employment_id)
);

create table if not exists hr.employee_military_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null references hr.employees(id) on delete cascade,
  employment_id uuid references hr.employments(id) on delete set null,
  event_type text not null check (event_type in ('profile_updated','employment_check_updated')),
  previous_values jsonb not null default '{}'::jsonb,
  new_values jsonb not null default '{}'::jsonb,
  reason text check (reason is null or length(reason) <= 500),
  changed_by_user_id uuid not null,
  created_at timestamptz not null default now()
);

create index if not exists employee_military_events_employee_idx
  on hr.employee_military_events(tenant_id, employee_id, created_at desc);

alter table hr.employee_military_profiles enable row level security;
alter table hr.employment_military_checks enable row level security;
alter table hr.employee_military_events enable row level security;

revoke all on hr.employee_military_profiles from public, anon, authenticated, service_role;
revoke all on hr.employment_military_checks from public, anon, authenticated, service_role;
revoke all on hr.employee_military_events from public, anon, authenticated, service_role;

insert into core.permissions(code,module_code,description,is_sensitive,status)
values
 ('hr.military_records.read','hr','Просмотр сведений воинского учёта',true,'active'),
 ('hr.military_records.manage','hr','Ведение сведений воинского учёта',true,'active')
on conflict (code) do update set
 module_code=excluded.module_code,
 description=excluded.description,
 is_sensitive=true,
 status='active';

insert into core.role_permissions(tenant_id,role_id,permission_id)
select r.tenant_id,r.id,p.id
from core.roles r
join core.permissions p on p.code in ('hr.military_records.read','hr.military_records.manage')
where r.status='active' and r.code in ('group_admin','group_owner')
and not exists (
 select 1 from core.role_permissions rp
 where rp.tenant_id=r.tenant_id and rp.role_id=r.id and rp.permission_id=p.id
);

create or replace function public.nexus_hr_get_employee_military_data(
 p_tenant_id uuid, p_actor_user_id uuid, p_employee_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, core, hr, public
as $$
declare v_profile jsonb; v_checks jsonb; v_events jsonb;
begin
 if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.military_records.read') then
  raise exception 'Insufficient permission to view military registration data' using errcode='42501';
 end if;
 if not exists(select 1 from hr.employees e where e.tenant_id=p_tenant_id and e.id=p_employee_id) then
  raise exception 'Employee not found' using errcode='P0002';
 end if;
 select to_jsonb(p) into v_profile
 from hr.employee_military_profiles p
 where p.tenant_id=p_tenant_id and p.employee_id=p_employee_id;
 select coalesce(jsonb_agg(
   jsonb_build_object(
     'id',c.id,'employment_id',c.employment_id,'company_id',em.company_id,
     'company_name',pa.display_name,'start_date',em.start_date,
     'document_form',c.document_form,'document_generated_at',c.document_generated_at,
     'checked_at',c.checked_at,'check_result',c.check_result,'check_method',c.check_method,
     'verified_by_user_id',c.verified_by_user_id,'notes',c.notes,
     'fresh_for_hire',case when c.document_generated_at is not null and em.start_date is not null
       then c.document_generated_at >= ((em.start_date::timestamp at time zone 'Europe/Kyiv') - interval '72 hours')
        and c.document_generated_at <= (em.start_date::timestamp at time zone 'Europe/Kyiv')
       else false end
   ) order by em.start_date desc
 ),'[]'::jsonb) into v_checks
 from hr.employment_military_checks c
 join hr.employments em on em.tenant_id=c.tenant_id and em.id=c.employment_id
 join core.companies co on co.tenant_id=em.tenant_id and co.id=em.company_id
 join parties.parties pa on pa.tenant_id=co.tenant_id and pa.id=co.party_id
 where c.tenant_id=p_tenant_id and em.employee_id=p_employee_id;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',ev.id,'employment_id',ev.employment_id,'event_type',ev.event_type,
   'previous_values',ev.previous_values,'new_values',ev.new_values,
   'reason',ev.reason,'changed_by_user_id',ev.changed_by_user_id,'created_at',ev.created_at
 ) order by ev.created_at desc),'[]'::jsonb)
 into v_events from hr.employee_military_events ev
 where ev.tenant_id=p_tenant_id and ev.employee_id=p_employee_id;
 return jsonb_build_object('success',true,'profile',coalesce(v_profile,'{}'::jsonb),'checks',v_checks,'history',v_events,
   'can_manage',hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.military_records.manage'));
end;
$$;

create or replace function public.nexus_hr_save_employee_military_profile(
 p_tenant_id uuid, p_actor_user_id uuid, p_employee_id uuid, p_data jsonb, p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, core, hr, public
as $$
declare v_old jsonb; v_new jsonb; v_key text; v_allowed text[] := array[
 'registration_category','registration_status','registration_body',
 'deferment_status','deferment_valid_until','reservation_status','reservation_valid_until','notes'
];
begin
 if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.military_records.manage') then
  raise exception 'Insufficient permission to manage military registration data' using errcode='42501';
 end if;
 if not exists(select 1 from hr.employees e where e.tenant_id=p_tenant_id and e.id=p_employee_id) then
  raise exception 'Employee not found' using errcode='P0002';
 end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' then
  raise exception 'Data object is required' using errcode='22023';
 end if;
 for v_key in select jsonb_object_keys(p_data) loop
  if not (v_key = any(v_allowed)) then raise exception 'Unsupported military profile field: %',v_key using errcode='22023'; end if;
 end loop;
 select to_jsonb(p) into v_old from hr.employee_military_profiles p
 where p.tenant_id=p_tenant_id and p.employee_id=p_employee_id for update;
 insert into hr.employee_military_profiles(
  tenant_id,employee_id,registration_category,registration_status,registration_body,
  deferment_status,deferment_valid_until,reservation_status,reservation_valid_until,notes,updated_by_user_id,updated_at
 ) values (
  p_tenant_id,p_employee_id,
  coalesce(nullif(p_data->>'registration_category',''),'unknown'),
  coalesce(nullif(p_data->>'registration_status',''),'unknown'),
  nullif(p_data->>'registration_body',''),
  coalesce(nullif(p_data->>'deferment_status',''),'unknown'),
  nullif(p_data->>'deferment_valid_until','')::date,
  coalesce(nullif(p_data->>'reservation_status',''),'unknown'),
  nullif(p_data->>'reservation_valid_until','')::date,
  nullif(btrim(p_data->>'notes'),''),
  p_actor_user_id,now()
 )
 on conflict (tenant_id,employee_id) do update set
  registration_category=excluded.registration_category,
  registration_status=excluded.registration_status,
  registration_body=excluded.registration_body,
  deferment_status=excluded.deferment_status,
  deferment_valid_until=excluded.deferment_valid_until,
  reservation_status=excluded.reservation_status,
  reservation_valid_until=excluded.reservation_valid_until,
  notes=excluded.notes,updated_by_user_id=excluded.updated_by_user_id,updated_at=now()
 returning to_jsonb(hr.employee_military_profiles.*) into v_new;
 insert into hr.employee_military_events(tenant_id,employee_id,event_type,previous_values,new_values,reason,changed_by_user_id)
 values(p_tenant_id,p_employee_id,'profile_updated',coalesce(v_old,'{}'::jsonb),v_new,nullif(btrim(p_reason),''),p_actor_user_id);
 return jsonb_build_object('success',true);
end;
$$;

create or replace function public.nexus_hr_save_employment_military_check(
 p_tenant_id uuid, p_actor_user_id uuid, p_employee_id uuid, p_employment_id uuid, p_data jsonb, p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, core, hr, public
as $$
declare v_old jsonb; v_new jsonb; v_key text; v_allowed text[] := array[
 'document_form','document_generated_at','checked_at','check_result','check_method','notes'
];
begin
 if not hr.actor_has_tenant_permission(p_tenant_id,p_actor_user_id,'hr.military_records.manage') then
  raise exception 'Insufficient permission to manage military registration data' using errcode='42501';
 end if;
 if not exists(select 1 from hr.employments em where em.tenant_id=p_tenant_id and em.id=p_employment_id and em.employee_id=p_employee_id) then
  raise exception 'Employment not found' using errcode='P0002';
 end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' then
  raise exception 'Data object is required' using errcode='22023';
 end if;
 for v_key in select jsonb_object_keys(p_data) loop
  if not (v_key = any(v_allowed)) then raise exception 'Unsupported military check field: %',v_key using errcode='22023'; end if;
 end loop;
 select to_jsonb(c) into v_old from hr.employment_military_checks c
 where c.tenant_id=p_tenant_id and c.employment_id=p_employment_id for update;
 insert into hr.employment_military_checks(
  tenant_id,employment_id,document_form,document_generated_at,checked_at,check_result,check_method,verified_by_user_id,notes,updated_at
 ) values (
  p_tenant_id,p_employment_id,nullif(p_data->>'document_form',''),
  nullif(p_data->>'document_generated_at','')::timestamptz,
  nullif(p_data->>'checked_at','')::timestamptz,
  coalesce(nullif(p_data->>'check_result',''),'not_checked'),
  nullif(p_data->>'check_method',''),
  case when nullif(p_data->>'checked_at','') is null then null else p_actor_user_id end,
  nullif(btrim(p_data->>'notes'),''),
  now()
 )
 on conflict (tenant_id,employment_id) do update set
  document_form=excluded.document_form,document_generated_at=excluded.document_generated_at,
  checked_at=excluded.checked_at,check_result=excluded.check_result,check_method=excluded.check_method,
  verified_by_user_id=excluded.verified_by_user_id,notes=excluded.notes,updated_at=now()
 returning to_jsonb(hr.employment_military_checks.*) into v_new;
 insert into hr.employee_military_events(tenant_id,employee_id,employment_id,event_type,previous_values,new_values,reason,changed_by_user_id)
 values(p_tenant_id,p_employee_id,p_employment_id,'employment_check_updated',coalesce(v_old,'{}'::jsonb),v_new,nullif(btrim(p_reason),''),p_actor_user_id);
 return jsonb_build_object('success',true);
end;
$$;

revoke all on function public.nexus_hr_get_employee_military_data(uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.nexus_hr_save_employee_military_profile(uuid,uuid,uuid,jsonb,text) from public, anon, authenticated;
revoke all on function public.nexus_hr_save_employment_military_check(uuid,uuid,uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.nexus_hr_get_employee_military_data(uuid,uuid,uuid) to service_role;
grant execute on function public.nexus_hr_save_employee_military_profile(uuid,uuid,uuid,jsonb,text) to service_role;
grant execute on function public.nexus_hr_save_employment_military_check(uuid,uuid,uuid,uuid,jsonb,text) to service_role;
