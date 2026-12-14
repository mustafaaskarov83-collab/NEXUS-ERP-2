-- Automatically assign immutable document numbers inside the database.
-- Format: CATEGORY-YYYY-NNNNNN (example: HR-2026-000001).
CREATE TABLE IF NOT EXISTS docs.document_number_counters (
 tenant_id uuid NOT NULL REFERENCES core.tenants(id) ON DELETE RESTRICT,
 company_scope uuid NOT NULL,
 category text NOT NULL CHECK (category IN ('hr','counterparty','internal','project','general')),
 number_year integer NOT NULL CHECK (number_year BETWEEN 2000 AND 9999),
 last_number bigint NOT NULL DEFAULT 0 CHECK (last_number >= 0),
 PRIMARY KEY (tenant_id,company_scope,category,number_year)
);
ALTER TABLE docs.document_number_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE docs.document_number_counters FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION docs.next_document_number(p_tenant_id uuid,p_company_id uuid,p_category text,p_document_date date)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, docs
AS $function$
DECLARE
 v_prefix text;
 v_year integer := extract(year from coalesce(p_document_date,current_date))::integer;
 v_company_scope uuid := coalesce(p_company_id,'00000000-0000-0000-0000-000000000000'::uuid);
 v_next bigint;
BEGIN
 v_prefix := CASE p_category WHEN 'hr' THEN 'HR' WHEN 'counterparty' THEN 'CTR'
  WHEN 'internal' THEN 'INT' WHEN 'project' THEN 'PRJ' WHEN 'general' THEN 'GEN' END;
 IF p_tenant_id IS NULL OR v_prefix IS NULL THEN
  RAISE EXCEPTION 'Невозможно присвоить номер документу: неизвестная категория.' USING errcode='22023';
 END IF;
 INSERT INTO docs.document_number_counters(tenant_id,company_scope,category,number_year,last_number)
 VALUES(p_tenant_id,v_company_scope,p_category,v_year,1)
 ON CONFLICT(tenant_id,company_scope,category,number_year)
 DO UPDATE SET last_number=docs.document_number_counters.last_number+1
 RETURNING last_number INTO v_next;
 RETURN v_prefix||'-'||v_year::text||'-'||lpad(v_next::text,6,'0');
END;
$function$;
REVOKE ALL ON FUNCTION docs.next_document_number(uuid,uuid,text,date) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION docs.api_create_document(
 p_tenant_id uuid,p_actor_user_id uuid,p_company_id uuid,p_type_code text,p_title text,
 p_employee_id uuid DEFAULT NULL,p_employment_id uuid DEFAULT NULL,p_document_number text DEFAULT NULL,
 p_issue_date date DEFAULT NULL,p_effective_date date DEFAULT NULL,p_expiry_date date DEFAULT NULL,p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','core','hr','docs'
AS $function$
DECLARE v_type docs.document_types%rowtype; v_document_id uuid; v_document_number text;
BEGIN
 IF nullif(btrim(p_title),'') IS NULL OR p_metadata IS NULL OR jsonb_typeof(p_metadata)<>'object' THEN
  RAISE EXCEPTION 'Укажите название документа и корректные дополнительные данные.' USING errcode='22023';
 END IF;
 SELECT * INTO v_type FROM docs.document_types WHERE code=p_type_code AND status='active'
  AND (tenant_id IS NULL OR tenant_id=p_tenant_id) ORDER BY tenant_id NULLS FIRST LIMIT 1;
 IF v_type.id IS NULL THEN RAISE EXCEPTION 'Тип документа не найден или отключён.' USING errcode='22023'; END IF;
 IF v_type.requires_employee AND p_employee_id IS NULL THEN
  RAISE EXCEPTION 'Для этого типа документа необходимо выбрать сотрудника.' USING errcode='22023';
 END IF;
 IF NOT docs.actor_can_access_document(p_tenant_id,p_actor_user_id,p_company_id,p_employee_id,v_type.category,'create') THEN
  RAISE EXCEPTION 'Недостаточно прав для создания этого документа в выбранной компании.' USING errcode='42501';
 END IF;
 IF p_employment_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM hr.employments em WHERE em.tenant_id=p_tenant_id AND em.id=p_employment_id
   AND em.employee_id=p_employee_id AND em.company_id=p_company_id
 ) THEN RAISE EXCEPTION 'Трудовые отношения не соответствуют выбранному сотруднику и компании.' USING errcode='22023'; END IF;
 v_document_number := docs.next_document_number(p_tenant_id,p_company_id,v_type.category,coalesce(p_issue_date,current_date));
 INSERT INTO docs.documents(tenant_id,company_id,document_type_id,employee_id,employment_id,title,document_number,status,
  issue_date,effective_date,expiry_date,metadata,created_by_user_id,updated_by_user_id)
 VALUES(p_tenant_id,p_company_id,v_type.id,p_employee_id,p_employment_id,btrim(p_title),v_document_number,'draft',
  p_issue_date,p_effective_date,p_expiry_date,p_metadata,p_actor_user_id,p_actor_user_id)
 RETURNING id INTO v_document_id;
 IF p_employee_id IS NOT NULL THEN
  INSERT INTO docs.document_links(tenant_id,document_id,entity_type,entity_id,link_role,created_by_user_id)
  VALUES(p_tenant_id,v_document_id,'employee',p_employee_id,'subject',p_actor_user_id) ON CONFLICT DO NOTHING;
 END IF;
 IF p_employment_id IS NOT NULL THEN
  INSERT INTO docs.document_links(tenant_id,document_id,entity_type,entity_id,link_role,created_by_user_id)
  VALUES(p_tenant_id,v_document_id,'employment',p_employment_id,'subject',p_actor_user_id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN jsonb_build_object('success',true,'document_id',v_document_id,'document_number',v_document_number);
END;
$function$;

-- Preserve the RPC signature but never let a caller change the assigned number.
CREATE OR REPLACE FUNCTION docs.api_update_document(
 p_tenant_id uuid,p_actor_user_id uuid,p_document_id uuid,p_title text,p_document_number text,
 p_issue_date date,p_effective_date date,p_expiry_date date,p_metadata jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','core','hr','docs'
AS $function$
DECLARE v_doc docs.documents%rowtype; v_category text;
BEGIN
 SELECT dt.category INTO v_category FROM docs.documents d JOIN docs.document_types dt ON dt.id=d.document_type_id
 WHERE d.tenant_id=p_tenant_id AND d.id=p_document_id;
 SELECT d.* INTO v_doc FROM docs.documents d WHERE d.tenant_id=p_tenant_id AND d.id=p_document_id FOR UPDATE;
 IF v_doc.id IS NULL THEN RAISE EXCEPTION 'Документ не найден.' USING errcode='P0002'; END IF;
 IF NOT docs.actor_can_access_document(p_tenant_id,p_actor_user_id,v_doc.company_id,v_doc.employee_id,v_category,'update') THEN
  RAISE EXCEPTION 'Недостаточно прав для изменения документа.' USING errcode='42501';
 END IF;
 IF v_doc.status NOT IN ('draft','rejected') THEN RAISE EXCEPTION 'Изменять можно только черновик или отклонённый документ.' USING errcode='55000'; END IF;
 IF nullif(btrim(p_title),'') IS NULL OR p_metadata IS NULL OR jsonb_typeof(p_metadata)<>'object' THEN
  RAISE EXCEPTION 'Название и дополнительные данные заполнены некорректно.' USING errcode='22023';
 END IF;
 UPDATE docs.documents SET title=btrim(p_title),issue_date=p_issue_date,effective_date=p_effective_date,
  expiry_date=p_expiry_date,metadata=p_metadata,updated_by_user_id=p_actor_user_id,updated_at=now()
 WHERE tenant_id=p_tenant_id AND id=p_document_id;
 RETURN jsonb_build_object('success',true,'document_id',p_document_id);
END;
$function$;
