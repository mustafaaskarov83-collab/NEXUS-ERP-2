# Primary company roles and individual permissions

## Rules

- A user may have one primary active role per company.
- Group-level roles remain separate and are not replaced by company role changes.
- Organizational-unit scoped roles remain a separate scope and were not changed by this migration.
- Additional permissions are assigned individually within a company and do not create another role.
- A company role change revokes the previous active company role assignment and inserts the new assignment in the same transaction.
- Previous assignments remain in `core.role_assignments` as history.
- Individual permission grants are stored in `core.user_permission_grants`, with validity dates, status, assigner and revocation metadata.
- Both `core.has_permission` and `hr.actor_has_permission` evaluate active individual company grants in addition to role permissions.

## Migration

`20261214060000_primary_company_role_and_individual_permissions.sql`

Applied to Supabase project `nvvxlucrilnclxswbpht`.

## Verification

- Unique partial index enforces one active company role per tenant membership and company.
- Existing active role assignments were checked before migration; no conflicting company assignments were present.
- Role replacement was tested inside a transaction and rolled back. The previous `employee` assignment became revoked and `company_admin` became active inside the test transaction.
- An individual `hr.military_records.manage` grant was inserted inside a transaction; `hr.actor_has_permission` returned true. Test transaction was rolled back.
- No real user role or permission was changed by these tests.

## Remaining implementation

- The user-management interface does not yet provide controls to grant/revoke individual permissions.
- A permission-management RPC and authenticated Edge Function are still required before administrators can manage `core.user_permission_grants` through the UI.
- The existing UI role selector can now use the new single-primary-role behavior through the updated database routine.
- Browser testing of role replacement remains outstanding.
