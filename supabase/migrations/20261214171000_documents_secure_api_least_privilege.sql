-- Keep create/update responses compatible with least-privilege users.
-- A user with create/update but without read must not gain document read access
-- merely because the mutation endpoint returns a full document.

create or replace function docs.api_create_document(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_company_id uuid,
  p_type_code text,
  p_title text,
  p_employee_id uuid default null,
  p_employment_id uuid default null,
  p_document_number text default null,
  p_issue_date date default null,
  p_effective_date date default null,
  p_expiry_date date default null,
  p_metadata jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, core, hr, docs
as $$
declare v_type docs.document_types%rowtype; v_document_id uuid;
begin
  if nullif(btrim(p_title),'') is null or p_metadata is null or jsonb_typeof(p_metadata)<>'object' then
    raise exception 'Укажите название документа и корректные дополнительные данные.' using errcode='22023';
  end if;

  select * into v_type from docs.document_types
  where code=p_type_code and status='active'
    and (tenant_id is null or tenant_id=p_tenant_id)
  order by tenant_id nulls first limit 1;

  if v_type.id is null then
    raise exception 'Тип документа не найден или отключён.' using errcode='22023';
  end if;
  if v_type.requires_employee and p_employee_id is null then
    raise exception 'Для этого типа документа необходимо выбрать сотрудника.' using errcode='22023';
  end if;
  if not docs.actor_can_access_document(
    p_tenant_id,p_actor_user_id,p_company_id,p_employee_id,v_type.category,'create'
  ) then
    raise exception 'Недостаточно прав для создания этого документа в выбранной компании.' using errcode='42501';
  end if;
  if p_employment_id is not null and not exists (
    select 1 from hr.employments em
    where em.tenant_id=p_tenant_id and em.id=p_employment_id
      and em.employee_id=p_employee_id and em.company_id=p_company_id
  ) then
    raise exception 'Трудовые отношения не соответствуют выбранному сотруднику и компании.' using errcode='22023';
  end if;

  insert into docs.documents(
    tenant_id,company_id,document_type_id,employee_id,employment_id,
    title,document_number,status,issue_date,effective_date,expiry_date,
    metadata,created_by_user_id,updated_by_user_id
  ) values (
    p_tenant_id,p_company_id,v_type.id,p_employee_id,p_employment_id,
    btrim(p_title),nullif(btrim(p_document_number),''),'draft',
    p_issue_date,p_effective_date,p_expiry_date,p_metadata,p_actor_user_id,p_actor_user_id
  ) returning id into v_document_id;

  if p_employee_id is not null then
    insert into docs.document_links(tenant_id,document_id,entity_type,entity_id,link_role,created_by_user_id)
    values (p_tenant_id,v_document_id,'employee',p_employee_id,'subject',p_actor_user_id)
    on conflict do nothing;
  end if;
  if p_employment_id is not null then
    insert into docs.document_links(tenant_id,document_id,entity_type,entity_id,link_role,created_by_user_id)
    values (p_tenant_id,v_document_id,'employment',p_employment_id,'subject',p_actor_user_id)
    on conflict do nothing;
  end if;

  return jsonb_build_object('success',true,'document_id',v_document_id);
end;
$$;

create or replace function docs.api_update_document(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_document_id uuid,
  p_title text,
  p_document_number text,
  p_issue_date date,
  p_effective_date date,
  p_expiry_date date,
  p_metadata jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, core, hr, docs
as $$
declare v_doc docs.documents%rowtype; v_category text;
begin
  select dt.category into v_category
  from docs.documents d join docs.document_types dt on dt.id=d.document_type_id
  where d.tenant_id=p_tenant_id and d.id=p_document_id;

  select d.* into v_doc
  from docs.documents d
  where d.tenant_id=p_tenant_id and d.id=p_document_id
  for update;

  if v_doc.id is null then
    raise exception 'Документ не найден.' using errcode='P0002';
  end if;
  if not docs.actor_can_access_document(
    p_tenant_id,p_actor_user_id,v_doc.company_id,v_doc.employee_id,v_category,'update'
  ) then
    raise exception 'Недостаточно прав для изменения документа.' using errcode='42501';
  end if;
  if v_doc.status not in ('draft','rejected') then
    raise exception 'Изменять можно только черновик или отклонённый документ.' using errcode='55000';
  end if;
  if nullif(btrim(p_title),'') is null or p_metadata is null or jsonb_typeof(p_metadata)<>'object' then
    raise exception 'Название и дополнительные данные заполнены некорректно.' using errcode='22023';
  end if;

  update docs.documents set
    title=btrim(p_title),
    document_number=nullif(btrim(p_document_number),''),
    issue_date=p_issue_date,effective_date=p_effective_date,expiry_date=p_expiry_date,
    metadata=p_metadata,updated_by_user_id=p_actor_user_id,updated_at=now()
  where tenant_id=p_tenant_id and id=p_document_id;

  return jsonb_build_object('success',true,'document_id',p_document_id);
end;
$$;

revoke all on function docs.api_create_document(uuid,uuid,uuid,text,text,uuid,uuid,text,date,date,date,jsonb) from public,anon,authenticated;
revoke all on function docs.api_update_document(uuid,uuid,uuid,text,text,date,date,date,jsonb) from public,anon,authenticated;
grant execute on function docs.api_create_document(uuid,uuid,uuid,text,text,uuid,uuid,text,date,date,date,jsonb) to service_role;
grant execute on function docs.api_update_document(uuid,uuid,uuid,text,text,date,date,date,jsonb) to service_role;
