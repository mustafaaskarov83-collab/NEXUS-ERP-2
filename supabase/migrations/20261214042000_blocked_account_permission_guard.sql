do $$
declare v_definition text;
begin
  v_definition := pg_get_functiondef('core.has_permission(uuid,text,uuid,uuid)'::regprocedure);
  v_definition := replace(
    v_definition,
    'and up.status = ''active''\n      and t.status = ''active''',
    'and up.status = ''active''\n      and not exists (select 1 from core.user_login_aliases ula where ula.user_id=tm.user_id and ula.status=''blocked'')\n      and t.status = ''active'''
  );
  if position('ula.status=''blocked''' in v_definition)=0 then
    raise exception 'Could not add blocked-account check to core.has_permission';
  end if;
  execute v_definition;
end $$;