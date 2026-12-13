-- Enforce company-scoped capacity for the six dimensions of the current
-- Excel-backed org structure. The legacy staffing_position_id guard remains.
-- Missing norms are permissive; an explicit zero norm blocks any positive FTE.
-- Current occupancy only: future start dates do not reserve capacity.

create or replace function hr.lock_org_staffing_capacity_bucket(
  p_tenant_id uuid,
  p_company_id uuid,
  p_dimension text,
  p_value text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, hr
as $$
begin
  if p_tenant_id is null or p_company_id is null
     or p_dimension is null or nullif(btrim(p_value), '') is null then
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      p_tenant_id::text || '|' || p_company_id::text || '|' ||
      p_dimension || '|' || btrim(p_value),
      0
    )
  );
end;
$$;

revoke all on function hr.lock_org_staffing_capacity_bucket(uuid,uuid,text,text)
  from public, anon, authenticated;

create or replace function hr.enforce_org_staffing_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, core, hr
as $$
declare
  v_old jsonb := '{}'::jsonb;
  v_new jsonb;
  v_bucket record;
  v_norm numeric(12,2);
  v_occupied numeric(12,2);
  v_projected numeric(12,2);
  v_tenant_id uuid;
  v_company_id uuid;
begin
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
  end if;
  v_new := to_jsonb(new);

  -- Lock both source and destination buckets in a stable order.
  for v_bucket in
    select distinct b.tenant_id, b.company_id, b.dimension, b.value
    from (
      select (v_old->>'tenant_id')::uuid tenant_id, (v_old->>'company_id')::uuid company_id,
             'department'::text dimension, v_old->>'org_department' value
      union all select (v_old->>'tenant_id')::uuid, (v_old->>'company_id')::uuid, 'position', v_old->>'org_position'
      union all select (v_old->>'tenant_id')::uuid, (v_old->>'company_id')::uuid, 'region', v_old->>'org_region'
      union all select (v_old->>'tenant_id')::uuid, (v_old->>'company_id')::uuid, 'city', v_old->>'org_city'
      union all select (v_old->>'tenant_id')::uuid, (v_old->>'company_id')::uuid, 'department_code', v_old->>'org_department_code'
      union all select (v_old->>'tenant_id')::uuid, (v_old->>'company_id')::uuid, 'project', v_old->>'org_project'
      union all select (v_new->>'tenant_id')::uuid, (v_new->>'company_id')::uuid, 'department', v_new->>'org_department'
      union all select (v_new->>'tenant_id')::uuid, (v_new->>'company_id')::uuid, 'position', v_new->>'org_position'
      union all select (v_new->>'tenant_id')::uuid, (v_new->>'company_id')::uuid, 'region', v_new->>'org_region'
      union all select (v_new->>'tenant_id')::uuid, (v_new->>'company_id')::uuid, 'city', v_new->>'org_city'
      union all select (v_new->>'tenant_id')::uuid, (v_new->>'company_id')::uuid, 'department_code', v_new->>'org_department_code'
      union all select (v_new->>'tenant_id')::uuid, (v_new->>'company_id')::uuid, 'project', v_new->>'org_project'
    ) b
    where b.tenant_id is not null and b.company_id is not null
      and nullif(btrim(b.value), '') is not null
    order by b.tenant_id, b.company_id, b.dimension, b.value
  loop
    perform hr.lock_org_staffing_capacity_bucket(
      v_bucket.tenant_id, v_bucket.company_id, v_bucket.dimension, v_bucket.value
    );
  end loop;

  -- Only active employments of active employees occupying a date-effective
  -- position count toward today's capacity. Future hires are not reservations.
  if new.status <> 'active'
     or new.start_date > current_date
     or (new.end_date is not null and new.end_date < current_date)
     or not exists (
       select 1 from hr.employees e
       where e.tenant_id = new.tenant_id and e.id = new.employee_id and e.status = 'active'
     ) then
    return new;
  end if;

  for v_bucket in
    select x.dimension, nullif(btrim(x.value), '') as value
    from (values
      ('department'::text, new.org_department),
      ('position'::text, new.org_position),
      ('region'::text, new.org_region),
      ('city'::text, new.org_city),
      ('department_code'::text, new.org_department_code),
      ('project'::text, new.org_project)
    ) x(dimension, value)
    where nullif(btrim(x.value), '') is not null
  loop
    select n.approved_units into v_norm
    from hr.org_structure_staffing_norms n
    where n.tenant_id = new.tenant_id
      and n.company_id = new.company_id
      and n.dimension = v_bucket.dimension
      and n.value = v_bucket.value;

    -- No row means no configured limit: allow, per the approved permissive rule.
    if not found then
      continue;
    end if;

    select coalesce(sum(em.staffing_fraction), 0)
      into v_occupied
    from hr.employments em
    join hr.employees e
      on e.tenant_id = em.tenant_id and e.id = em.employee_id
    where em.tenant_id = new.tenant_id
      and em.company_id = new.company_id
      and em.id <> new.id
      and em.status = 'active'
      and e.status = 'active'
      and em.start_date <= current_date
      and (em.end_date is null or em.end_date >= current_date)
      and case v_bucket.dimension
        when 'department' then em.org_department
        when 'position' then em.org_position
        when 'region' then em.org_region
        when 'city' then em.org_city
        when 'department_code' then em.org_department_code
        when 'project' then em.org_project
      end = v_bucket.value;

    v_projected := v_occupied + new.staffing_fraction;
    if v_projected > v_norm then
      raise exception
        'Превышен штатный норматив: измерение %, значение "%", утверждено %, после изменения будет % FTE',
        v_bucket.dimension, v_bucket.value, v_norm, v_projected
        using errcode = '23514';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists org_staffing_capacity_guard on hr.employments;
create trigger org_staffing_capacity_guard
before insert or update of
  tenant_id, employee_id, company_id, status, start_date, end_date, staffing_fraction,
  org_department, org_position, org_region, org_city, org_department_code, org_project
on hr.employments
for each row execute function hr.enforce_org_staffing_capacity();

create or replace function hr.enforce_org_staffing_norm_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, core, hr
as $$
declare
  v_old jsonb := '{}'::jsonb;
  v_new jsonb;
  v_bucket record;
  v_occupied numeric(12,2);
begin
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
  end if;
  v_new := to_jsonb(new);

  -- The same lock key is used by employment writes.
  for v_bucket in
    select distinct b.tenant_id, b.company_id, b.dimension, b.value
    from (
      select (v_old->>'tenant_id')::uuid tenant_id, (v_old->>'company_id')::uuid company_id,
             v_old->>'dimension' dimension, v_old->>'value' value
      union all
      select (v_new->>'tenant_id')::uuid, (v_new->>'company_id')::uuid,
             v_new->>'dimension', v_new->>'value'
    ) b
    where b.tenant_id is not null and b.company_id is not null
      and nullif(btrim(b.dimension), '') is not null
      and nullif(btrim(b.value), '') is not null
    order by b.tenant_id, b.company_id, b.dimension, b.value
  loop
    perform hr.lock_org_staffing_capacity_bucket(
      v_bucket.tenant_id, v_bucket.company_id, v_bucket.dimension, v_bucket.value
    );
  end loop;

  select coalesce(sum(em.staffing_fraction), 0)
    into v_occupied
  from hr.employments em
  join hr.employees e
    on e.tenant_id = em.tenant_id and e.id = em.employee_id
  where em.tenant_id = new.tenant_id
    and em.company_id = new.company_id
    and em.status = 'active'
    and e.status = 'active'
    and em.start_date <= current_date
    and (em.end_date is null or em.end_date >= current_date)
    and case new.dimension
      when 'department' then em.org_department
      when 'position' then em.org_position
      when 'region' then em.org_region
      when 'city' then em.org_city
      when 'department_code' then em.org_department_code
      when 'project' then em.org_project
    end = new.value;

  if new.approved_units < v_occupied then
    raise exception
      'Нельзя установить норматив ниже фактической занятости: измерение %, значение "%", занято %, новая норма % FTE',
      new.dimension, new.value, v_occupied, new.approved_units
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists org_staffing_norm_capacity_guard on hr.org_structure_staffing_norms;
create trigger org_staffing_norm_capacity_guard
before insert or update of tenant_id, company_id, dimension, value, approved_units
on hr.org_structure_staffing_norms
for each row execute function hr.enforce_org_staffing_norm_capacity();

revoke all on function hr.enforce_org_staffing_capacity() from public, anon, authenticated;
revoke all on function hr.enforce_org_staffing_norm_capacity() from public, anon, authenticated;


-- Re-activating an employee can make existing active employments count again.
-- Guard that transition too, otherwise an employee status change could bypass
-- the employment-row trigger.
create or replace function hr.enforce_org_staffing_capacity_on_employee_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, core, hr
as $$
declare
  v_employment record;
  v_bucket record;
  v_norm numeric(12,2);
  v_occupied numeric(12,2);
  v_projected numeric(12,2);
begin
  if new.status <> 'active' or old.status = 'active' then
    return new;
  end if;

  -- Acquire every affected bucket lock in a deterministic global order.
  for v_bucket in
    select distinct em.tenant_id, em.company_id, x.dimension, x.value
    from hr.employments em
    cross join lateral (values
      ('department'::text, em.org_department),
      ('position'::text, em.org_position),
      ('region'::text, em.org_region),
      ('city'::text, em.org_city),
      ('department_code'::text, em.org_department_code),
      ('project'::text, em.org_project)
    ) x(dimension, value)
    where em.tenant_id = new.tenant_id and em.employee_id = new.id
      and em.status = 'active'
      and em.start_date <= current_date
      and (em.end_date is null or em.end_date >= current_date)
      and nullif(btrim(x.value), '') is not null
    order by em.tenant_id, em.company_id, x.dimension, x.value
  loop
    perform hr.lock_org_staffing_capacity_bucket(
      v_bucket.tenant_id, v_bucket.company_id, v_bucket.dimension, v_bucket.value
    );
  end loop;

  for v_employment in
    select em.*
    from hr.employments em
    where em.tenant_id = new.tenant_id and em.employee_id = new.id
      and em.status = 'active'
      and em.start_date <= current_date
      and (em.end_date is null or em.end_date >= current_date)
  loop
    for v_bucket in
      select x.dimension, nullif(btrim(x.value), '') as value
      from (values
        ('department'::text, v_employment.org_department),
        ('position'::text, v_employment.org_position),
        ('region'::text, v_employment.org_region),
        ('city'::text, v_employment.org_city),
        ('department_code'::text, v_employment.org_department_code),
        ('project'::text, v_employment.org_project)
      ) x(dimension, value)
      where nullif(btrim(x.value), '') is not null
    loop
      select n.approved_units into v_norm
      from hr.org_structure_staffing_norms n
      where n.tenant_id = v_employment.tenant_id
        and n.company_id = v_employment.company_id
        and n.dimension = v_bucket.dimension
        and n.value = v_bucket.value;

      if not found then
        continue;
      end if;

      select coalesce(sum(em.staffing_fraction), 0)
        into v_occupied
      from hr.employments em
      join hr.employees e
        on e.tenant_id = em.tenant_id and e.id = em.employee_id
      where em.tenant_id = v_employment.tenant_id
        and em.company_id = v_employment.company_id
        and em.id <> v_employment.id
        and em.status = 'active'
        and e.status = 'active'
        and em.start_date <= current_date
        and (em.end_date is null or em.end_date >= current_date)
        and case v_bucket.dimension
          when 'department' then em.org_department
          when 'position' then em.org_position
          when 'region' then em.org_region
          when 'city' then em.org_city
          when 'department_code' then em.org_department_code
          when 'project' then em.org_project
        end = v_bucket.value;

      v_projected := v_occupied + v_employment.staffing_fraction;
      if v_projected > v_norm then
        raise exception
          'Нельзя активировать сотрудника: превышен штатный норматив по измерению %, значение "%", утверждено %, занято будет % FTE',
          v_bucket.dimension, v_bucket.value, v_norm, v_projected
          using errcode = '23514';
      end if;
    end loop;
  end loop;

  return new;
end;
$$;

drop trigger if exists employee_org_staffing_capacity_guard on hr.employees;
create trigger employee_org_staffing_capacity_guard
before update of status on hr.employees
for each row execute function hr.enforce_org_staffing_capacity_on_employee_status();

revoke all on function hr.enforce_org_staffing_capacity_on_employee_status() from public, anon, authenticated;
