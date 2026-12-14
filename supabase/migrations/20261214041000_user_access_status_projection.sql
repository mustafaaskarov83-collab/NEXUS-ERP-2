do $$
declare v_definition text;
begin
  v_definition := pg_get_functiondef('public.nexus_list_group_users(uuid,uuid,text)'::regprocedure);
  v_definition := replace(
    v_definition,
    '''status'', cm.status',
    '''status'', case when exists (
          select 1 from core.access_revocations ar
          where ar.tenant_id=cm.tenant_id and ar.user_id=cm.user_id
            and ar.scope_type=''company'' and ar.company_id=cm.company_id
            and ar.status=''active'' and (ar.expires_at is null or ar.expires_at>now())
        ) then ''blocked'' else cm.status end'
  );
  if position('then ''blocked'' else cm.status end' in v_definition)=0 then
    raise exception 'Could not patch company access status projection';
  end if;
  execute v_definition;
end $$;