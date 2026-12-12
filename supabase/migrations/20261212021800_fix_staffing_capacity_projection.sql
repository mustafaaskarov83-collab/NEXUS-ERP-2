create or replace function hr.validate_staffing_position_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, core, hr
as $function$
declare
  v_occupied numeric(8,2);
  v_staffing hr.staffing_positions%rowtype;
begin
  if tg_table_name='staffing_positions' then
    perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text || ':' || new.id::text,0));
    v_occupied:=hr.staffing_occupied_units(new.tenant_id,new.id);
    if new.approved_units < v_occupied then
      raise exception 'Approved staffing units (%) cannot be below occupied units (%)',new.approved_units,v_occupied
        using errcode='23514';
    end if;
    if exists(
      select 1 from hr.employments em
      where em.tenant_id=new.tenant_id and em.staffing_position_id=new.id
        and (em.company_id is distinct from new.company_id
          or em.position_id is distinct from new.position_id
          or em.organizational_unit_id is distinct from coalesce(new.subdivision_unit_id,new.department_unit_id))
    ) then
      raise exception 'Cannot change company, department or position while employees are assigned. Reassign employees first.'
        using errcode='23514';
    end if;
  else
    if new.staffing_position_id is not null then
      perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text || ':' || new.staffing_position_id::text,0));
      select * into v_staffing from hr.staffing_positions
      where tenant_id=new.tenant_id and id=new.staffing_position_id;
      if not found then
        raise exception 'Staffing position not found' using errcode='23503';
      end if;

      if new.status in ('planned','active','suspended') then
        if v_staffing.status<>'active' then
          raise exception 'Cannot assign an active employment to a closed or archived staffing position' using errcode='23514';
        end if;
        if new.company_id is distinct from v_staffing.company_id
           or new.position_id is distinct from v_staffing.position_id
           or new.organizational_unit_id is distinct from coalesce(v_staffing.subdivision_unit_id,v_staffing.department_unit_id) then
          raise exception 'Employment company, department and position must match the selected staffing position' using errcode='23514';
        end if;
      end if;

      v_occupied:=hr.staffing_occupied_units(new.tenant_id,new.staffing_position_id);
      if tg_op='UPDATE' and old.staffing_position_id=new.staffing_position_id
         and old.status in ('planned','active','suspended') then
        v_occupied:=v_occupied-coalesce(old.staffing_fraction,0);
      end if;
      if new.status in ('planned','active','suspended') then
        v_occupied:=v_occupied+coalesce(new.staffing_fraction,0);
      end if;
      if v_occupied > v_staffing.approved_units then
        raise exception 'Staffing capacity exceeded: approved %, projected occupied %',v_staffing.approved_units,v_occupied
          using errcode='23514';
      end if;
    end if;
  end if;
  return new;
end;
$function$;
