-- Return permissive capacity warnings for a saved employment.
-- Called only by the authenticated hr-employee-card Edge Function using service_role.

create or replace function public.nexus_hr_get_employment_capacity_warnings(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_employment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, core, hr, public
as $$
declare
  v_company_id uuid;
  v_dimensions jsonb;
  v_warnings jsonb;
begin
  if p_tenant_id is null or p_actor_user_id is null or p_employment_id is null then
    raise exception 'Не удалось определить трудоустройство или пользователя' using errcode='22023';
  end if;

  select em.company_id,
    jsonb_build_array(
      jsonb_build_object('dimension','department','label','Отдел','value',em.org_department),
      jsonb_build_object('dimension','position','label','Должность','value',em.org_position),
      jsonb_build_object('dimension','region','label','Регион','value',em.org_region),
      jsonb_build_object('dimension','city','label','Город','value',em.org_city),
      jsonb_build_object('dimension','department_code','label','Код отдела','value',em.org_department_code),
      jsonb_build_object('dimension','project','label','Проект','value',em.org_project)
    )
  into v_company_id, v_dimensions
  from hr.employments em
  where em.tenant_id=p_tenant_id and em.id=p_employment_id;

  if v_company_id is null then
    raise exception 'Трудоустройство не найдено' using errcode='P0002';
  end if;

  if not hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage',v_company_id,null) then
    raise exception 'Недостаточно прав для просмотра штатных предупреждений' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'dimension',d->>'dimension',
    'label',d->>'label',
    'value',btrim(d->>'value'),
    'message',(d->>'label') || ' «' || btrim(d->>'value') ||
      '»: штатный норматив не задан; оформление разрешено без контроля ёмкости.'
  ) order by d->>'label'),'[]'::jsonb)
  into v_warnings
  from jsonb_array_elements(v_dimensions) d
  where nullif(btrim(d->>'value'),'') is not null
    and not exists (
      select 1 from hr.org_structure_staffing_norms n
      where n.tenant_id=p_tenant_id
        and n.company_id=v_company_id
        and n.dimension=d->>'dimension'
        and n.value=btrim(d->>'value')
    );

  return jsonb_build_object('success',true,'warnings',v_warnings);
end;
$$;

revoke all on function public.nexus_hr_get_employment_capacity_warnings(uuid,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.nexus_hr_get_employment_capacity_warnings(uuid,uuid,uuid)
  to service_role;
