# NEXUS ERP 2.0 — Migration reconciliation

Audit date: 2026-12-14  
Project ref: `nvvxlucrilnclxswbpht`  
Repository: `mustafaaskarov83-collab/NEXUS-ERP-2`, branch `main`

## Summary

| Item | Count |
|---|---:|
| Applied migration records in Supabase | 80 |
| SQL migration files in GitHub | 25 |
| Matching by migration name (timestamp prefix ignored) | 23 |
| Applied migrations with no matching SQL file | 57 |
| Repository SQL files with no matching applied migration record | 2 |

The comparison is by migration **name**, not timestamp. There are known timestamp/version differences for at least some matching names. Do not rename or replay an applied migration to make timestamps align.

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
| `20261209233535` | `hr_employee_personal_details_and_auto_number` |
| `20261209234203` | `hr_employee_card_detail_and_personal_history` |
| `20261209235516` | `hr_employment_details_and_history` |
| `20261209235708` | `hr_compensation_access_controls` |
| `20261210001123` | `hr_staffing_schedule_foundation` |
| `20261210001158` | `hr_staffing_schedule_options` |
| `20261210001257` | `hr_staffing_history_listing` |
| `20261210001416` | `hr_staffing_position_catalog_create` |
| `20261210001834` | `hr_employment_staffing_assignment` |
| `20261210001925` | `hr_staffing_assignment_integrity` |
| `20261210001933` | `hr_staffing_assignment_guard_all_updates` |
| `20261211223457` | `hr_staffing_arbitrary_depth_org_units` |
| `20261211234356` | `hr_scope_aware_permissions` |
| `20261211234457` | `scope_staffing_catalog_and_empty_company_access` |
| `20261211234842` | `hr_employee_and_employment_scope_permissions` |
| `20261211235958` | `20261212150000_hr_employee_onboarding_details` |
| `20261212000827` | `hr_onboarding_staffing_assignment` |
| `20261212001043` | `fix_staffing_capacity_projection` |
| `20261212203811` | `hr_candidate_portal_foundation` |
| `20261212203820` | `hr_candidate_portal_api` |
| `20261212211917` | `military_registration_foundation` |
| `20261212212105` | `hr_military_records_candidate_intake` |
| `20261212212125` | `hr_candidate_military_rpc_access` |
| `20261212213449` | `candidate_employee_conversion_link` |
| `20261212213626` | `protect_converted_candidate_status` |
| `20261212214251` | `fix_employee_onboarding_overload` |
| `20261212230805` | `add_org_structure_excel_import` |
| `20261212230826` | `fix_org_structure_import_analytics_code` |
| `20261212231101` | `expose_org_import_analytics_in_staffing_options` |
| `20261212233108` | `org_structure_reference_catalog` |
| `20261212233159` | `org_structure_import_options_logic_fix` |
| `20261212233307` | `org_structure_options_read_api` |
| `20261212233444` | `employment_org_structure_option_link` |
| `20261212233711` | `org_unit_import_code_company_scope` |
| `20261212234812` | `separate_employment_analytics_fields` |
| `20261212235308` | `preserve_staffing_events_when_clearing_org_structure` |
| `20261212235951` | `hr_independent_reference_catalogs` |
| `20261213000446` | `hr_import_independent_reference_catalogs` |
| `20261213001234` | `hr_remove_legacy_org_and_use_reference_catalogs` |
| `20261213001333` | `hr_reference_catalog_list` |
| `20261213001432` | `clear_legacy_org_structure_data` |
| `20261213001842` | `retire_legacy_org_structure_rpc` |
| `20261213002916` | `single_org_structure_excel_dataset` |
| `20261213003258` | `remove_separate_org_catalog_tables` |
| `20261213004318` | `allow_manual_org_structure_values` |
| `20261213005240` | `fix_hr_employment_org_reference_saving` |
| `20261213005642` | `fix_hr_employee_list_position_and_compensation_guard` |
| `20261213005850` | `restrict_hr_definer_rpcs_to_edge_service_role` |
| `20261213005944` | `retire_legacy_hr_org_option_rpc_access` |
| `20261213224649` | `add_company_scoped_org_staffing_norms` |
| `20261213224703` | `deduplicate_org_structure_excel_import` |
| `20261213224816` | `allow_org_staffing_company_autoselect` |
| `20261213224842` | `keep_staffing_norms_in_sync_with_org_renames` |
| `20261213230218` | `hr_effective_date_staffing_alignment` |

## Applied migrations missing matching source files

The following 57 names exist in the Supabase migration history but have no matching SQL file in the current GitHub `supabase/migrations/` directory:

- `core_foundation_001`
- `core_organization_and_rbac_002`
- `core_access_history_delegation_and_audit`
- `core_settings_and_dictionaries`
- `core_tenant_consistency_constraints`
- `core_permission_evaluation_function`
- `core_permission_scope_alignment`
- `core_disable_unbounded_delegation`
- `protect_organizational_unit_hierarchy_cycles`
- `handle_direct_self_reference_in_unit_hierarchy`
- `sync_auth_users_to_core_user_profiles`
- `add_secure_group_user_listing`
- `hr_foundation_employees_employments_001`
- `hr_employee_list_api_001`
- `hr_employee_list_scope_fix_001`
- `hr_employee_list_labels_001`
- `hr_employee_create_api_001`
- `scope_user_management_permissions`
- `respect_company_revocations_in_user_list`
- `hr_staffing_schedule_foundation`
- `hr_staffing_schedule_options`
- `hr_staffing_history_listing`
- `hr_staffing_position_catalog_create`
- `hr_employment_staffing_assignment`
- `hr_staffing_assignment_integrity`
- `hr_staffing_assignment_guard_all_updates`
- `20261212150000_hr_employee_onboarding_details`
- `hr_candidate_portal_foundation`
- `hr_candidate_portal_api`
- `add_org_structure_excel_import`
- `fix_org_structure_import_analytics_code`
- `expose_org_import_analytics_in_staffing_options`
- `org_structure_reference_catalog`
- `org_structure_import_options_logic_fix`
- `org_structure_options_read_api`
- `employment_org_structure_option_link`
- `org_unit_import_code_company_scope`
- `separate_employment_analytics_fields`
- `preserve_staffing_events_when_clearing_org_structure`
- `hr_independent_reference_catalogs`
- `hr_import_independent_reference_catalogs`
- `hr_remove_legacy_org_and_use_reference_catalogs`
- `hr_reference_catalog_list`
- `clear_legacy_org_structure_data`
- `retire_legacy_org_structure_rpc`
- `single_org_structure_excel_dataset`
- `remove_separate_org_catalog_tables`
- `allow_manual_org_structure_values`
- `fix_hr_employment_org_reference_saving`
- `fix_hr_employee_list_position_and_compensation_guard`
- `restrict_hr_definer_rpcs_to_edge_service_role`
- `retire_legacy_hr_org_option_rpc_access`
- `add_company_scoped_org_staffing_norms`
- `deduplicate_org_structure_excel_import`
- `allow_org_staffing_company_autoselect`
- `keep_staffing_norms_in_sync_with_org_renames`
- `hr_effective_date_staffing_alignment`

**Important:** Supabase migration history stores version/name metadata, not necessarily the original SQL body. Do not recreate these historical migrations by guessing from the current schema. Recover exact SQL only from a trustworthy source (prior commits, backups, local project copies, deployment artifacts). Otherwise mark the current schema baseline separately from unrecovered historical migration source.

## Repository migration files without matching applied records

- `candidate_document_categories`
- `fix_staffing_capacity_trigger_timing`

These files must not be applied automatically. First inspect whether their intended schema effects are already present in the live database and determine why no matching migration-history record exists.

## Edge Function reconciliation

As of this audit, Supabase has 14 deployed Edge Functions. All 14 now have an `index.ts` in GitHub and were compared byte-for-byte against the deployed source.

- 14/14 source files match deployed `index.ts`.
- `hr-create-employee` was stale and has been synchronized to deployed version 7.
- `hr-staffing` was stale; its current deployed version 4 is a small retired/410 handler and is now synchronized as-is. The old repository source remains in Git history.
- `hr-employee-card` version 13 and `candidate-portal` version 7 were already exact matches.
- The other deployed sources were restored from Supabase into GitHub.

The comparison covers the returned `index.ts` source. Runtime settings such as `verify_jwt`, deployed version, and any future additional files must also be tracked in a deployment manifest.

## Baseline status

- [x] Read the full applied migration manifest from Supabase.
- [x] Enumerate repository migration files.
- [x] Compare migration names.
- [x] Retrieve all 14 deployed Edge Function entrypoints.
- [x] Restore missing Edge Function source files and synchronize stale entrypoints.
- [x] Capture live table/column/key metadata for all 50 application tables in `SCHEMA-METADATA-SNAPSHOT.json`.
- [x] Capture 140 indexes, 8 triggers and trigger function bodies, 67 routines, 393 table grants, views, policies and 5 installed extensions in `SCHEMA-OBJECTS-SNAPSHOT.json`.
- [ ] Obtain a true schema-only SQL dump (including ownership, ACL defaults, sequences, types/domains, event triggers and complete recreation semantics).
- [ ] Review schema dump against the repository and mark the baseline reproducible.
- [ ] Establish a clean-install verification path.

A table inventory or generated TypeScript types are not substitutes for a schema-only SQL dump. The connected Supabase operations available in this session expose schema metadata and SQL execution but do not provide a native `pg_dump --schema-only` export. The two JSON snapshots are useful catalog evidence, but they are not replayable DDL and must not be represented as a full backup. The baseline dump remains open until it can be generated with Supabase CLI/pg_dump from a database connection using appropriate read-only credentials or another trusted export mechanism. Do not send database passwords or secret keys in chat.

## Required rule for future changes

1. Create the migration SQL file in GitHub first.
2. Review the complete SQL and expected impact.
3. Apply that exact file to Supabase once.
4. Verify the migration history and resulting schema.
5. Never make an undocumented production schema change.

## Out-of-band schema effects discovered

The two repository files without matching migration-history records are not equivalent situations:

### `fix_staffing_capacity_trigger_timing`

- The repository SQL creates `employments_staffing_capacity_guard` as a **BEFORE** trigger.
- The live database currently has that same trigger timing and column list.
- The migration history has no matching record.

This means the intended effect is already present in the live schema, but its migration-history provenance is unresolved. Do not replay the file blindly. Determine whether it was applied manually or through another migration and reconcile the history through a reviewed process.

### `candidate_document_categories`

- The live table has the `document_type` column.
- Both the six-argument and seven-argument `nexus_candidate_add_file` overloads exist.
- The live check constraint includes `military_registration`, which is **not** present in the current repository migration file's allowed-value list.
- The deployed `candidate-portal` version 7 source sends `p_document_type`.

Therefore the live schema contains a later/different form of this change than the repository file. The current file is not a trustworthy replay script for production. Recover the actual deployed SQL/source history or create a carefully reviewed forward reconciliation migration after full comparison.

