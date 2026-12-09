# NEXUS ERP 2.0 — Live schema inventory

> Read-only PostgreSQL catalog inventory. This is not a runnable SQL dump or complete backup.

- Supabase project ref: `nvvxlucrilnclxswbpht`
- Captured UTC: `2026-12-09 23:19:30`
- Base tables in CORE/HR/parties/audit: **37**
- Routines in CORE/HR/parties/audit/public: **22**

## Tables by schema

### audit (1)

- `audit_events`

### core (29)

- `access_revocation_events`
- `access_revocations`
- `companies`
- `company_memberships`
- `company_settings`
- `dictionary_definitions`
- `dictionary_scopes`
- `dictionary_translations`
- `dictionary_values`
- `organizational_unit_types`
- `organizational_units`
- `permissions`
- `role_assignment_events`
- `role_assignments`
- `role_delegation_events`
- `role_delegation_permissions`
- `role_delegations`
- `role_permissions`
- `roles`
- `setting_definitions`
- `system_settings`
- `tenant_memberships`
- `tenant_settings`
- `tenants`
- `unit_company_relationships`
- `user_login_aliases`
- `user_person_links`
- `user_profiles`
- `user_settings`

### hr (4)

- `employees`
- `employment_events`
- `employments`
- `positions`

### parties (3)

- `organizations`
- `parties`
- `persons`

## Verified design facts

- All 37 application tables in the audited schemas have RLS enabled.
- The HR tables employees, employments, employment_events, and positions have FORCE ROW LEVEL SECURITY enabled.
- CORE/parties/audit tables use default-deny policies in the current access model; do not add client policies without an explicit access design.
- Current HR tables contain no employee or employment records at the time of audit.

## Limitations

This inventory is a name/count snapshot only. It does not contain complete column definitions, constraints, indexes, triggers, policies, routine bodies, grants, enum definitions, views, Storage policies, Auth configuration, Edge Function source/secrets, or user data.

It cannot restore production. A restorable baseline requires a reviewed schema-only dump plus separate protected data and Edge Function/configuration backups. Do not apply this inventory as a migration.