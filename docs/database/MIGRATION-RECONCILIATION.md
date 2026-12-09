# NEXUS ERP 2.0 — Migration reconciliation

- Project ref: `nvvxlucrilnclxswbpht`
- Repository: `mustafaaskarov83-collab/NEXUS-ERP-2`
- Supabase reports **26** applied migration records.
- Exact SQL-file count and paths in GitHub remain unverified. Expected timestamped paths under `supabase/migrations/` returned 404; code search did not locate registered names.

## Applied migration manifest

| Version | Name |
|---|---|
| `20261208082103` | `core_foundation_001` |
| `20261208082215` | `core_organization_and_rbac_002` |
| `20261208082317` | `core_access_history_delegation_and_audit` |
| `20261208082339` | `core_settings_and_dictionaries` |
| `20261208082421` | `core_tenant_consistency_constraints` |
| `20261208082512` | `core_permission_evaluation_function` |
| `20261208082526` | `core_permission_scope_alignment` |
| `20261208082630` | `core_disable_unbounded_delegation` |
| `20261208083332` | `protect_organizational_unit_hierarchy_cycles` |
| `20261208083409` | `handle_direct_self_reference_in_unit_hierarchy` |
| `20261208083625` | `sync_auth_users_to_core_user_profiles` |
| `20261208092045` | `add_secure_group_user_listing` |
| `20261208234714` | `hr_foundation_employees_employments_001` |
| `20261208235752` | `hr_employee_list_api_001` |
| `20261208235822` | `hr_employee_list_scope_fix_001` |
| `20261209000754` | `hr_employee_list_labels_001` |
| `20261209001601` | `hr_employee_create_api_001` |
| `20261209004207` | `scope_user_management_permissions` |
| `20261209004516` | `respect_company_revocations_in_user_list` |
| `20261209010023` | `activate_group_membership_after_email_confirmation` |
| `20261209220926` | `username_accounts_001` |
| `20261209220939` | `username_accounts_002` |
| `20261209220944` | `username_accounts_003` |
| `20261209221019` | `username_accounts_004` |
| `20261209221138` | `username_accounts_005` |
| `20261209222153` | `link_username_accounts_to_hr_employees` |

## Reconciliation rules

1. Locate every SQL file in GitHub and compare version/timestamp with this manifest.
2. Mark a registered migration without source as missing; never fabricate its historical SQL from the current schema.
3. Never rename, delete, rewrite, or replay a migration already applied in production merely to make names match.
4. Obtain a reviewed schema-only dump before creating a clean-install baseline.
5. Commit and review future migrations in GitHub before applying each once to Supabase.
6. Verify local and remote migration histories after every approved deployment.

## Status

- [x] Read migration manifest from Supabase.
- [x] Capture table inventory from PostgreSQL catalogs.
- [ ] Enumerate all repository SQL files and paths.
- [ ] Obtain and review complete schema-only dump.
- [ ] Compare source files with applied records.
- [ ] Establish reproducible baseline.

No Supabase schema or data was modified during this audit.