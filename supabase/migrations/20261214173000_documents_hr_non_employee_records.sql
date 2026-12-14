-- HR documents that belong to a position (for example job descriptions)
-- may be company-scoped without being attached to one employee.
create or replace function docs.actor_can_access_document(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_company_id uuid,
  p_employee_id uuid,
  p_category text,
  p_action text
) returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, core, hr, docs
as $$
declare
  v_permission text;
  v_has_document_permission boolean := false;
  v_has_employee_permission boolean := true;
begin
  if p_tenant_id is null or p_actor_user_id is null
     or p_action not in ('read','create','update') then
    return false;
  end if;

  if p_category = 'hr' then
    if p_company_id is null then return false; end if;

    v_permission := case p_action
      when 'read' then 'hr.documents.read'
      when 'create' then 'hr.documents.create'
      when 'update' then 'hr.documents.manage'
    end;

    v_has_document_permission :=
      hr.actor_has_permission(p_tenant_id,p_actor_user_id,v_permission,p_company_id,null)
      or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.documents.manage',p_company_id,null);

    if p_employee_id is not null then
      v_has_employee_permission :=
        (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employees.read',p_company_id,null)
         or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.employments.manage',p_company_id,null))
        and exists (
          select 1 from hr.employees e
          where e.tenant_id=p_tenant_id and e.id=p_employee_id
        )
        and exists (
          select 1 from hr.employments em
          where em.tenant_id=p_tenant_id and em.employee_id=p_employee_id
            and em.company_id=p_company_id
        );
    end if;

    return v_has_document_permission and v_has_employee_permission;
  end if;

  v_permission := case p_action
    when 'read' then 'documents.documents.read'
    when 'create' then 'documents.documents.create'
    when 'update' then 'documents.documents.update'
  end;

  return
    hr.actor_has_permission(p_tenant_id,p_actor_user_id,v_permission,p_company_id,null)
    or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'documents.documents.manage',p_company_id,null);
end;
$$;

revoke all on function docs.actor_can_access_document(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function docs.actor_can_access_document(uuid,uuid,uuid,uuid,text,text) to service_role;
