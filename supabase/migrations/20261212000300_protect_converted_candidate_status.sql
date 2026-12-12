
create or replace function public.nexus_hr_candidate_update(
  p_tenant_id uuid,
  p_application_id uuid,
  p_status text,
  p_public_status_message text default null,
  p_internal_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
  v_linked_employee_id uuid;
begin
  if auth.uid() is null or not hr.actor_has_tenant_permission(
    p_tenant_id, auth.uid(), 'hr.employees.update'
  ) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  if p_status not in ('submitted','in_review','documents_requested','approved','rejected') then
    raise exception 'Invalid candidate status' using errcode = '22023';
  end if;

  select a.linked_employee_id into v_linked_employee_id
  from hr.candidate_applications a
  where a.id = p_application_id and a.tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'Candidate application not found' using errcode = 'P0002';
  end if;
  if v_linked_employee_id is not null and p_status <> 'approved' then
    raise exception 'A converted candidate application must remain approved' using errcode = '23514';
  end if;

  update hr.candidate_applications a
  set status = p_status,
      public_status_message = nullif(left(trim(coalesce(p_public_status_message,'')),1000),''),
      internal_note = nullif(left(trim(coalesce(p_internal_note,'')),2000),''),
      reviewed_at = case when p_status = 'submitted' then a.reviewed_at else coalesce(a.reviewed_at, now()) end,
      updated_at = now()
  where a.id = p_application_id and a.tenant_id = p_tenant_id
  returning a.id into v_id;

  return jsonb_build_object('success',true,'application_id',v_id);
end;
$function$;
