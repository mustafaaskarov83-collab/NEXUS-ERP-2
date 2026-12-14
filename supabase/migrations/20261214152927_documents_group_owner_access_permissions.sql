-- DOCUMENTS permissions for the tenant-level group owner.
-- Ordinary employee roles receive no grants from this migration.
INSERT INTO core.role_permissions (tenant_id, role_id, permission_id)
SELECT r.tenant_id, r.id, p.id
FROM core.roles r
JOIN core.permissions p ON p.code IN (
  'documents.documents.read',
  'documents.documents.create',
  'documents.documents.update',
  'hr.documents.read',
  'hr.documents.create',
  'hr.documents.manage'
) AND p.status = 'active'
WHERE r.tenant_id = '6810e02b-5357-4b29-a91d-b35c7535685c'::uuid
  AND r.code = 'group_owner'
  AND r.scope_type = 'tenant'
  AND r.status = 'active'
ON CONFLICT DO NOTHING;
