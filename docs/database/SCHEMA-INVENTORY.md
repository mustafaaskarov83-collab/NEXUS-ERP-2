# NEXUS ERP 2.0 — Live schema inventory

Audit date: 2026-12-14  
Supabase project: `nvvxlucrilnclxswbpht`  
PostgreSQL major version: 17

This is a catalog-based inventory of application tables and row counts. Detailed live metadata is stored in [SCHEMA-METADATA-SNAPSHOT.json](SCHEMA-METADATA-SNAPSHOT.json); indexes, triggers, routine definitions, grants, views and policies are in [SCHEMA-OBJECTS-SNAPSHOT.json](SCHEMA-OBJECTS-SNAPSHOT.json). These are catalog snapshots, **not** a schema-only SQL dump and do not replace one.

## Application tables

All 50 listed application tables have RLS enabled. No direct table policies were returned by the current security advisor for these schemas; the current design relies on server-side Edge Functions and privileged RPC paths. This must be reviewed together with grants and endpoint authorization, not treated as proof of security by itself.

| Schema | Table | Rows |
|---|---|---:|
| core | tenants | 1 |
| core | user_profiles | 1 |
| core | companies | 1 |
| core | tenant_memberships | 1 |
| core | company_memberships | 1 |
| core | user_person_links | 0 |
| core | organizational_unit_types | 0 |
| core | organizational_units | 0 |
| core | unit_company_relationships | 0 |
| core | permissions | 23 |
| core | roles | 4 |
| core | role_permissions | 52 |
| core | role_assignments | 1 |
| core | role_assignment_events | 1 |
| core | role_delegations | 0 |
| core | role_delegation_permissions | 0 |
| core | role_delegation_events | 0 |
| core | access_revocations | 0 |
| core | access_revocation_events | 0 |
| core | setting_definitions | 0 |
| core | system_settings | 0 |
| core | tenant_settings | 0 |
| core | company_settings | 0 |
| core | user_settings | 0 |
| core | dictionary_definitions | 0 |
| core | dictionary_values | 0 |
| core | dictionary_translations | 0 |
| core | dictionary_scopes | 0 |
| core | user_login_aliases | 0 |
| audit | audit_events | 27 |
| parties | parties | 3 |
| parties | persons | 2 |
| parties | organizations | 1 |
| hr | employees | 2 |
| hr | positions | 0 |
| hr | employments | 2 |
| hr | employment_events | 8 |
| hr | employee_personal_events | 1 |
| hr | staffing_positions | 0 |
| hr | staffing_position_events | 5 |
| hr | candidate_applications | 2 |
| hr | candidate_application_files | 7 |
| hr | employee_military_profiles | 2 |
| hr | employment_military_checks | 0 |
| hr | employee_military_events | 5 |
| hr | employee_military_documents | 0 |
| hr | org_structure_import_batches | 0 |
| hr | org_structure_options | 0 |
| hr | org_structure_data | 60 |
| hr | org_structure_staffing_norms | 132 |

## Installed extensions

The current extension listing reports these installed extensions:

- `pgcrypto` 1.3 (schema `extensions`)
- `uuid-ossp` 1.1 (schema `extensions`)
- `supabase_vault` 0.3.2 (schema `vault`)
- `pg_stat_statements` 1.11 (schema `extensions`)
- `plpgsql` 1.0 (schema `pg_catalog`)

Other extensions returned by the platform are available/default-version metadata, not evidence that they are installed.

## Current key counts

- 2 employees
- 2 employments
- 8 employment events
- 2 candidate applications
- 7 candidate application files
- 2 employee military profiles
- 5 military events
- 60 imported/manual org-structure rows
- 132 company-scoped staffing norms

## Important limitations

This inventory does not include complete DDL for every object. A proper baseline still needs tables and columns, defaults, primary/foreign/check constraints, indexes, policies, triggers, views, functions, grants, sequences, and extension definitions in a schema-only export.

See:
- [Migration reconciliation](MIGRATION-RECONCILIATION.md)
- [Official org structure and staffing model](../architecture/ORG-STRUCTURE-AND-STAFFING-MODEL-v1.md)
- [Legacy dependency register](../architecture/LEGACY-DEPENDENCIES.md)
