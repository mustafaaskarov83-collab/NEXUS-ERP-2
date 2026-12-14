create or replace function docs.api_get_document(
  p_tenant_id uuid,p_actor_user_id uuid,p_document_id uuid
) returns jsonb
language plpgsql
stable security definer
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
      'change_note',v.change_note,'created_at',v.created_at,
      'uploaded_by_user_id',v.uploaded_by_user_id,
      'uploaded_by_name',coalesce((select up.display_name from core.user_profiles up
        where up.user_id=v.uploaded_by_user_id),'Пользователь')
    ) order by v.version_number desc) from docs.document_versions v
      where v.tenant_id=d.tenant_id and v.document_id=d.id),'[]'::jsonb),
    'relations',coalesce((select jsonb_agg(jsonb_build_object(
      'id',r.id,'related_document_id',r.related_document_id,'relation_type',r.relation_type
    )) from docs.document_relations r where r.tenant_id=d.tenant_id and r.document_id=d.id),'[]'::jsonb),
    'links',coalesce((select jsonb_agg(jsonb_build_object(
      'id',l.id,'entity_type',l.entity_type,'entity_id',l.entity_id,'link_role',l.link_role
    )) from docs.document_links l where l.tenant_id=d.tenant_id and l.document_id=d.id),'[]'::jsonb)
  ) into v_result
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

revoke all on function docs.api_get_document(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function docs.api_get_document(uuid,uuid,uuid) to service_role;
