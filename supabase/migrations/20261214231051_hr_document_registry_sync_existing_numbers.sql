-- Synchronize legacy HR onboarding registry entries with the numbers already assigned to their employments.
-- Only metadata-only draft entries created by HR onboarding are eligible; uploaded documents and other records remain untouched.
UPDATE docs.documents d
SET document_number = CASE
  WHEN dt.code='hiring_order' THEN em.hiring_order_number
  WHEN dt.code='employment_contract' THEN em.employment_contract_number
  ELSE d.document_number
END,
updated_at=now()
FROM docs.document_types dt, hr.employments em
WHERE d.document_type_id=dt.id
  AND d.tenant_id=em.tenant_id
  AND d.employment_id=em.id
  AND dt.code IN ('hiring_order','employment_contract')
  AND d.status='draft'
  AND d.metadata->>'source'='hr_onboarding'
  AND NOT EXISTS (
    SELECT 1 FROM docs.document_versions v
    WHERE v.tenant_id=d.tenant_id AND v.document_id=d.id
  )
  AND (
    (dt.code='hiring_order' AND em.hiring_order_number IS NOT NULL AND d.document_number IS DISTINCT FROM em.hiring_order_number)
    OR
    (dt.code='employment_contract' AND em.employment_contract_number IS NOT NULL AND d.document_number IS DISTINCT FROM em.employment_contract_number)
  );