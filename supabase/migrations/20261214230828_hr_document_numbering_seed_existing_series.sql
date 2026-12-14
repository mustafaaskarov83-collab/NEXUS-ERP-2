-- Continue the existing company/year sequences instead of restarting from 1.
INSERT INTO docs.document_number_counters(tenant_id,company_scope,category,number_year,last_number)
SELECT tenant_id,company_id,'hiring_order',extract(year from coalesce(hiring_order_date,start_date,current_date))::integer,
       max(substring(hiring_order_number from '([0-9]+)$')::bigint)
FROM hr.employments
WHERE nullif(btrim(hiring_order_number),'') IS NOT NULL AND hiring_order_number ~ '[0-9]+$'
GROUP BY tenant_id,company_id,extract(year from coalesce(hiring_order_date,start_date,current_date))::integer
ON CONFLICT (tenant_id,company_scope,category,number_year)
DO UPDATE SET last_number=greatest(docs.document_number_counters.last_number,excluded.last_number);

INSERT INTO docs.document_number_counters(tenant_id,company_scope,category,number_year,last_number)
SELECT tenant_id,company_id,'employment_contract',extract(year from coalesce(employment_contract_date,start_date,current_date))::integer,
       max(substring(employment_contract_number from '([0-9]+)$')::bigint)
FROM hr.employments
WHERE nullif(btrim(employment_contract_number),'') IS NOT NULL AND employment_contract_number ~ '[0-9]+$'
GROUP BY tenant_id,company_id,extract(year from coalesce(employment_contract_date,start_date,current_date))::integer
ON CONFLICT (tenant_id,company_scope,category,number_year)
DO UPDATE SET last_number=greatest(docs.document_number_counters.last_number,excluded.last_number);