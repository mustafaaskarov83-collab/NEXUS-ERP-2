
do $patch$
declare v_def text; v_old text; v_new text;
begin
  v_def:=pg_get_functiondef('public.nexus_hr_list_staffing_positions(uuid,uuid)'::regprocedure);
  v_old:=$old$ if not exists(
    select 1 from hr.staffing_positions sp
    where sp.tenant_id=p_tenant_id and sp.status<>'archived'
      and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',sp.company_id,sp.department_unit_id)
        or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',sp.company_id,sp.department_unit_id))
  ) then
  raise exception 'Insufficient permission to view staffing schedule' using errcode='42501';
 end if;
$old$;
  v_new:=$new$ if not exists(
    select 1 from core.companies c
    where c.tenant_id=p_tenant_id and c.status='active'
      and (
        hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',c.id,null)
        or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',c.id,null)
        or exists(
          select 1 from core.organizational_units ou
          where ou.tenant_id=p_tenant_id and ou.status='active'
            and (ou.company_id is null or ou.company_id=c.id)
            and (
              hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',c.id,ou.id)
              or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',c.id,ou.id)
            )
        )
      )
  ) then
  raise exception 'Insufficient permission to view staffing schedule' using errcode='42501';
 end if;
$new$;
  if position(v_old in v_def)>0 then v_def:=replace(v_def,v_old,v_new);
  elsif position('from core.companies c' in v_def)=0 then raise exception 'Could not locate staffing-list authorization guard';
  end if;
  v_old:=$old$ where u.tenant_id=p_tenant_id and u.status='active';
$old$;
  v_new:=$new$where u.tenant_id=p_tenant_id and u.status='active'
 and exists(
   select 1 from core.companies c
   where c.tenant_id=p_tenant_id and c.status='active'
     and (u.company_id is null or u.company_id=c.id)
     and (
       hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',c.id,null)
       or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',c.id,null)
       or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',c.id,u.id)
       or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',c.id,u.id)
     )
 );
$new$;
  if position(v_old in v_def)>0 then v_def:=replace(v_def,v_old,v_new); end if;
  v_old:=$old$where p.tenant_id=p_tenant_id and p.status='active';
$old$;
  v_new:=$new$where p.tenant_id=p_tenant_id and p.status='active'
 and (
   p.company_id is null
   or exists(
     select 1 from core.companies c
     where c.tenant_id=p_tenant_id and c.id=p.company_id and c.status='active'
       and (
         hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',c.id,null)
         or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',c.id,null)
         or exists(
           select 1 from core.organizational_units ou
           where ou.tenant_id=p_tenant_id and (ou.company_id is null or ou.company_id=c.id)
             and (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.read',c.id,ou.id)
               or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.staffing.manage',c.id,ou.id))
         )
       )
   )
 );
$new$;
  if position(v_old in v_def)>0 then v_def:=replace(v_def,v_old,v_new); end if;
  execute v_def;
end;
$patch$;
