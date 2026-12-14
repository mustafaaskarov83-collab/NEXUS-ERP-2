-- Secure server-side API boundary for DOCUMENTS.
-- Only service_role can execute these SECURITY DEFINER routines.
-- Edge Functions must derive p_actor_user_id from a verified Supabase JWT.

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
    -- HR records are always company-scoped. This prevents a person's
    -- records in one employer from becoming visible to another employer.
    if p_company_id is null or p_employee_id is null then
      return false;
    end if;

    v_permission := case p_action
      when 'read' then 'hr.documents.read'
      when 'create' then 'hr.documents.create'
      when 'update' then 'hr.documents.manage'
    end;

    v_has_document_permission :=
      hr.actor_has_permission(p_tenant_id,p_actor_user_id,v_permission,p_company_id,null)
      or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.documents.manage',p_company_id,null);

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

    return v_has_document_permission and v_has_employee_permission;
  end if;

  v_permission := case p_action
    when 'read' then 'documents.documents.read'
    when 'create' then 'documents.documents.create'
    when 'update' then 'documents.documents.update'
  end;

  v_has_document_permission :=
    hr.actor_has_permission(p_tenant_id,p_actor_user_id,v_permission,p_company_id,null)
    or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'documents.documents.manage',p_company_id,null);

  return v_has_document_permission;
end;
$$;

create or replace function docs.api_list_document_types(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_company_id uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, core, hr, docs
as $$
declare v_result jsonb;
begin
  if not exists (
    select 1 from core.tenant_memberships tm
    join core.user_profiles up on up.user_id=tm.user_id and up.status='active'
    join core.tenants t on t.id=tm.tenant_id and t.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id
      and tm.status='active' and (tm.ended_at is null or tm.ended_at>now())
  ) then
    raise exception 'Нет активного доступа к группе компаний.' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',dt.id,'code',dt.code,'category',dt.category,'name',dt.name,
    'description',dt.description,'requires_employee',dt.requires_employee
  ) order by dt.category,dt.name),'[]'::jsonb)
  into v_result
  from docs.document_types dt
  where dt.status='active'
    and (dt.tenant_id is null or dt.tenant_id=p_tenant_id)
    and (
      (dt.category='hr' and p_company_id is not null and
        (hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.documents.read',p_company_id,null)
         or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.documents.create',p_company_id,null)
         or hr.actor_has_permission(p_tenant_id,p_actor_user_id,'hr.documents.manage',p_company_id,null)))
      or (dt.category<>'hr' and
        (docs.actor_can_access_document(p_tenant_id,p_actor_user_id,p_company_id,null,dt.category,'read')
         or docs.actor_can_access_document(p_tenant_id,p_actor_user_id,p_company_id,null,dt.category,'create')))
    );

  return jsonb_build_object('success',true,'types',v_result);
end;
$$;

create or replace function docs.api_list_documents(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_company_id uuid default null,
  p_employee_id uuid default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, core, hr, docs
as $$
declare v_rows jsonb;
begin
  if p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0 then
    raise exception 'Некорректные параметры списка документов.' using errcode='22023';
  end if;

  if not exists (
    select 1 from core.tenant_memberships tm
    join core.user_profiles up on up.user_id=tm.user_id and up.status='active'
    join core.tenants t on t.id=tm.tenant_id and t.status='active'
    where tm.tenant_id=p_tenant_id and tm.user_id=p_actor_user_id
      and tm.status='active' and (tm.ended_at is null or tm.ended_at>now())
  ) then
    raise exception 'Нет активного доступа к группе компаний.' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc),'[]'::jsonb)
  into v_rows
  from (
    select d.id,d.tenant_id,d.company_id,d.document_type_id,dt.code as document_type_code,
      dt.name as document_type_name,dt.category,d.employee_id,d.employment_id,
      d.title,d.document_number,d.status,d.issue_date,d.effective_date,d.expiry_date,
      d.external_reference,d.metadata,d.created_at,d.updated_at,
      (select jsonb_build_object('id',v.id,'version_number',v.version_number,
        'file_name',v.file_name,'mime_type',v.mime_type,'size_bytes',v.size_bytes,
        'created_at',v.created_at)
       from docs.document_versions v
       where v.tenant_id=d.tenant_id and v.document_id=d.id
       order by v.version_number desc limit 1) as latest_version
    from docs.documents d
    join docs.document_types dt on dt.id=d.document_type_id
    where d.tenant_id=p_tenant_id
      and (p_company_id is null or d.company_id=p_company_id)
      and (p_employee_id is null or d.employee_id=p_employee_id)
      and (nullif(btrim(p_search),'') is null
        or d.title ilike '%'||btrim(p_search)||'%'
        or coalesce(d.document_number,'') ilike '%'||btrim(p_search)||'%'
        or dt.name ilike '%'||btrim(p_search)||'%')
      and docs.actor_can_access_document(
        d.tenant_id,p_actor_user_id,d.company_id,d.employee_id,dt.category,'read'
      )
    order by d.updated_at desc
    limit p_limit offset p_offset
  ) x;

  return jsonb_build_object('success',true,'documents',v_rows);
end;
$$;

create or replace function docs.api_get_document(
  p_tenant_id uuid,
  p_actor_user_id uuid,
  p_document_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, core, hr, docs
as $$
declare v_result jsonb;
begin
  select jsonb_build_object(
    'id',d.id,'tenant_id',d.tenant_id,'company_id',d.company_id,
    'document_type_id',d.document_type_id,'document_type_code',dt.code,
    'document_type_name',dt.name,'category',dt.category,
    'employee_id',d.employee_id,'employment_id',d.employment_id,
    'title',d.title,'document_number',d.document_number,'status',d.status,
    'issue_date',d.issue_date,'effective_date',d.effective_date,'expiry_date',d.expiry_date,
    'external_reference',d.external_reference,'metadata',d.metadata,
    'created_at',d.created_at,'updated_at',d.updated_at,
    'versions',coalesce((select jsonb_agg(jsonb_build_object(
      'id',v.id,'version_number',v.version_number,'file_name',v.file_name,
      'mime_type',v.mime_type,'size_bytes',v.size_bytes,'checksum_sha256',v.checksum_sha256,
      'change_note',v.change_note,'created_at',v.created_at
    ) order by v.version_number desc) from docs.document_versions v
      where v.tenant_id=d.tenant_id and v.document_id=d.id),'[]'::jsonb),
    'relations',coalesce((select jsonb_agg(jsonb_build_object(
      'id',r.id,'related_document_id',r.related_document_id,'relation_type',r.relation_type
    )) from docs.document_relations r where r.tenant_id=d.tenant_id and r.document_id=d.id),'[]'::jsonb),
    'links',coalesce((select jsonb_agg(jsonb_build_object(
      'id',l.id,'entity_type',l.entity_type,'entity_id',l.entity_id,'link_role',l.link_role
    )) from docs.document_links l where l.tenant_id=d.tenant_id and l.document_id=d.id),'[]'::jsonb)
  )
  into v_result
  from docs.documents d
  join docs.document_types dt on dt.id=d.document_type_id
  where d.tenant_id=p_tenant_id and d.id=p_document_id
    and docs.actor_can_access_document(d.tenant_id,p_actor_user_id,d.company_id,d.employee_id,dt.category,'read');

  if v_result is null then
    raise exception 'Документ не найден или у вас нет доступа.' using errcode='42501';
  end if;
  return jsonb_build_object('success',true,'document',v_result);
end;
$$;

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

  return docs.api_get_document(p_tenant_id,p_actor_user_id,v_document_id);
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

  return docs.api_get_document(p_tenant_id,p_actor_user_id,p_document_id);
end;
$$;

revoke all on function docs.actor_can_access_document(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function docs.api_list_document_types(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_list_documents(uuid,uuid,uuid,uuid,text,integer,integer) from public,anon,authenticated;
revoke all on function docs.api_get_document(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function docs.api_create_document(uuid,uuid,uuid,text,text,uuid,uuid,text,date,date,date,jsonb) from public,anon,authenticated;
revoke all on function docs.api_update_document(uuid,uuid,uuid,text,text,date,date,date,jsonb) from public,anon,authenticated;

grant execute on function docs.actor_can_access_document(uuid,uuid,uuid,uuid,text,text) to service_role;
grant execute on function docs.api_list_document_types(uuid,uuid,uuid) to service_role;
grant execute on function docs.api_list_documents(uuid,uuid,uuid,uuid,text,integer,integer) to service_role;
grant execute on function docs.api_get_document(uuid,uuid,uuid) to service_role;
grant execute on function docs.api_create_document(uuid,uuid,uuid,text,text,uuid,uuid,text,date,date,date,jsonb) to service_role;
grant execute on function docs.api_update_document(uuid,uuid,uuid,text,text,date,date,date,jsonb) to service_role;
