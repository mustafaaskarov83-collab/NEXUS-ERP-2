# NEXUS ERP 2.0 — Database Schema Snapshot

Generated: 2026-12-09T23:26:52.904044+00:00  
Project: `NEXUS-ERP-2` (`nvvxlucrilnclxswbpht`)  
PostgreSQL: 17.12

> **Read-only structural snapshot, not a native pg_dump and not a restorable backup.** No table row data, passwords, tokens, or employee records are included. Supabase-managed schemas are excluded. Application schemas inspected: `core`, `parties`, `hr`, `audit`.

## Scope
- 37 application tables and 22 routines.
- Includes columns, types, nullability, defaults, constraints, indexes, RLS/FORCE RLS flags, policies, triggers, and routine signatures/security flags.
- Excludes table data, grants/ownership, full extension configuration, Edge Function source, secrets, Auth configuration, and Storage objects.
- Applied migration history remains the authoritative sequence of changes.

## Tables

### audit.audit_events

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | YES | — |
| `actor_user_id` | uuid | YES | — |
| `event_type` | text | NO | — |
| `module_code` | text | NO | — |
| `entity_schema` | text | YES | — |
| `entity_table` | text | YES | — |
| `entity_id` | text | YES | — |
| `occurred_at` | timestamp with time zone | NO | now() |
| `request_id` | text | YES | — |
| `ip_address` | inet | YES | — |
| `user_agent` | text | YES | — |
| `details` | jsonb | NO | '{}'::jsonb |

**Constraints**
- CHECK `17671_18438_13_not_null`: details IS NOT NULL
- CHECK `17671_18438_1_not_null`: id IS NOT NULL
- CHECK `17671_18438_4_not_null`: event_type IS NOT NULL
- CHECK `17671_18438_5_not_null`: module_code IS NOT NULL
- CHECK `17671_18438_9_not_null`: occurred_at IS NOT NULL
- FOREIGN KEY `audit_events_actor_user_id_fkey`: actor_user_id
- CHECK `audit_events_event_type_check`: (length(TRIM(BOTH FROM event_type)) > 0)
- CHECK `audit_events_module_code_check`: (length(TRIM(BOTH FROM module_code)) > 0)
- PRIMARY KEY `audit_events_pkey`: id
- FOREIGN KEY `audit_events_tenant_id_fkey`: tenant_id

**Indexes**
- `audit_events_pkey`: `CREATE UNIQUE INDEX audit_events_pkey ON audit.audit_events USING btree (id)`
- `idx_audit_events_actor_time`: `CREATE INDEX idx_audit_events_actor_time ON audit.audit_events USING btree (actor_user_id, occurred_at DESC)`
- `idx_audit_events_tenant_time`: `CREATE INDEX idx_audit_events_tenant_time ON audit.audit_events USING btree (tenant_id, occurred_at DESC)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.access_revocation_events

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `revocation_id` | uuid | NO | — |
| `event_type` | text | NO | — |
| `actor_user_id` | uuid | YES | — |
| `event_at` | timestamp with time zone | NO | now() |
| `reason` | text | YES | — |
| `details` | jsonb | NO | '{}'::jsonb |

**Constraints**
- CHECK `17660_18412_1_not_null`: id IS NOT NULL
- CHECK `17660_18412_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18412_3_not_null`: revocation_id IS NOT NULL
- CHECK `17660_18412_4_not_null`: event_type IS NOT NULL
- CHECK `17660_18412_6_not_null`: event_at IS NOT NULL
- CHECK `17660_18412_8_not_null`: details IS NOT NULL
- FOREIGN KEY `access_revocation_events_actor_user_id_fkey`: actor_user_id
- CHECK `access_revocation_events_event_type_check`: (event_type = ANY (ARRAY['created'::text, 'lifted'::text, 'expired'::text]))
- PRIMARY KEY `access_revocation_events_pkey`: id
- FOREIGN KEY `access_revocation_events_revocation_id_fkey`: revocation_id
- FOREIGN KEY `access_revocation_events_tenant_id_fkey`: tenant_id
- FOREIGN KEY `access_revocation_events_tenant_revocation_fkey`: tenant_id, revocation_id

**Indexes**
- `access_revocation_events_pkey`: `CREATE UNIQUE INDEX access_revocation_events_pkey ON core.access_revocation_events USING btree (id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.access_revocations

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `user_id` | uuid | NO | — |
| `scope_type` | text | NO | — |
| `company_id` | uuid | YES | — |
| `organizational_unit_id` | uuid | YES | — |
| `reason` | text | NO | — |
| `revoked_at` | timestamp with time zone | NO | now() |
| `revoked_by_user_id` | uuid | YES | — |
| `expires_at` | timestamp with time zone | YES | — |
| `status` | text | NO | 'active'::text |

**Constraints**
- CHECK `17660_18373_11_not_null`: status IS NOT NULL
- CHECK `17660_18373_1_not_null`: id IS NOT NULL
- CHECK `17660_18373_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18373_3_not_null`: user_id IS NOT NULL
- CHECK `17660_18373_4_not_null`: scope_type IS NOT NULL
- CHECK `17660_18373_7_not_null`: reason IS NOT NULL
- CHECK `17660_18373_8_not_null`: revoked_at IS NOT NULL
- CHECK `access_revocations_check`: (((scope_type = 'tenant'::text) AND (company_id IS NULL) AND (organizational_unit_id IS NULL)) OR ((scope_type = 'company'::text) AND (company_id IS NOT NULL) AND (organizational_unit_id IS NULL)) OR ((scope_type = 'organizational_unit'::text) AND (company_id IS NULL) AND (organizational_unit_id IS NOT NULL)))
- PRIMARY KEY `access_revocations_pkey`: id
- CHECK `access_revocations_reason_check`: (length(TRIM(BOTH FROM reason)) > 0)
- FOREIGN KEY `access_revocations_revoked_by_user_id_fkey`: revoked_by_user_id
- CHECK `access_revocations_scope_type_check`: (scope_type = ANY (ARRAY['tenant'::text, 'company'::text, 'organizational_unit'::text]))
- CHECK `access_revocations_status_check`: (status = ANY (ARRAY['active'::text, 'lifted'::text, 'expired'::text]))
- FOREIGN KEY `access_revocations_tenant_id_company_id_fkey`: tenant_id, company_id
- FOREIGN KEY `access_revocations_tenant_id_fkey`: tenant_id
- UNIQUE `access_revocations_tenant_id_id_key`: tenant_id, id
- FOREIGN KEY `access_revocations_tenant_id_organizational_unit_id_fkey`: tenant_id, organizational_unit_id
- FOREIGN KEY `access_revocations_user_id_fkey`: user_id

**Indexes**
- `access_revocations_pkey`: `CREATE UNIQUE INDEX access_revocations_pkey ON core.access_revocations USING btree (id)`
- `access_revocations_tenant_id_id_key`: `CREATE UNIQUE INDEX access_revocations_tenant_id_id_key ON core.access_revocations USING btree (tenant_id, id)`
- `idx_access_revocations_user_scope`: `CREATE INDEX idx_access_revocations_user_scope ON core.access_revocations USING btree (tenant_id, user_id, status, revoked_at DESC)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.companies

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `party_id` | uuid | NO | — |
| `code` | text | NO | — |
| `status` | text | NO | 'active'::text |
| `is_primary` | boolean | NO | false |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_17757_1_not_null`: id IS NOT NULL
- CHECK `17660_17757_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_17757_3_not_null`: party_id IS NOT NULL
- CHECK `17660_17757_4_not_null`: code IS NOT NULL
- CHECK `17660_17757_5_not_null`: status IS NOT NULL
- CHECK `17660_17757_6_not_null`: is_primary IS NOT NULL
- CHECK `17660_17757_7_not_null`: created_at IS NOT NULL
- CHECK `17660_17757_8_not_null`: updated_at IS NOT NULL
- CHECK `companies_code_check`: ((code = lower(code)) AND (code ~ '^[a-z0-9][a-z0-9_-]*$'::text))
- PRIMARY KEY `companies_pkey`: id
- CHECK `companies_status_check`: (status = ANY (ARRAY['active'::text, 'suspended'::text, 'archived'::text]))
- UNIQUE `companies_tenant_id_code_key`: tenant_id, code
- FOREIGN KEY `companies_tenant_id_fkey`: tenant_id
- UNIQUE `companies_tenant_id_id_key`: tenant_id, id
- FOREIGN KEY `companies_tenant_id_party_id_fkey`: tenant_id, party_id
- UNIQUE `companies_tenant_id_party_id_key`: tenant_id, party_id

**Indexes**
- `companies_one_primary_per_tenant`: `CREATE UNIQUE INDEX companies_one_primary_per_tenant ON core.companies USING btree (tenant_id) WHERE ((is_primary = true) AND (status = 'active'::text))`
- `companies_pkey`: `CREATE UNIQUE INDEX companies_pkey ON core.companies USING btree (id)`
- `companies_tenant_id_code_key`: `CREATE UNIQUE INDEX companies_tenant_id_code_key ON core.companies USING btree (tenant_id, code)`
- `companies_tenant_id_id_key`: `CREATE UNIQUE INDEX companies_tenant_id_id_key ON core.companies USING btree (tenant_id, id)`
- `companies_tenant_id_party_id_key`: `CREATE UNIQUE INDEX companies_tenant_id_party_id_key ON core.companies USING btree (tenant_id, party_id)`
- `companies_tenant_status_idx`: `CREATE INDEX companies_tenant_status_idx ON core.companies USING btree (tenant_id, status)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.company_memberships

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `company_id` | uuid | NO | — |
| `tenant_membership_id` | uuid | NO | — |
| `user_id` | uuid | NO | — |
| `status` | text | NO | 'invited'::text |
| `joined_at` | timestamp with time zone | YES | — |
| `ended_at` | timestamp with time zone | YES | — |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_17813_1_not_null`: id IS NOT NULL
- CHECK `17660_17813_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_17813_3_not_null`: company_id IS NOT NULL
- CHECK `17660_17813_4_not_null`: tenant_membership_id IS NOT NULL
- CHECK `17660_17813_5_not_null`: user_id IS NOT NULL
- CHECK `17660_17813_6_not_null`: status IS NOT NULL
- CHECK `17660_17813_9_not_null`: created_at IS NOT NULL
- CHECK `company_memberships_check`: ((ended_at IS NULL) OR (joined_at IS NULL) OR (ended_at >= joined_at))
- PRIMARY KEY `company_memberships_pkey`: id
- CHECK `company_memberships_status_check`: (status = ANY (ARRAY['invited'::text, 'active'::text, 'suspended'::text, 'revoked'::text, 'ended'::text]))
- FOREIGN KEY `company_memberships_tenant_id_company_id_fkey`: tenant_id, company_id
- FOREIGN KEY `company_memberships_tenant_id_tenant_membership_id_user_id_fkey`: tenant_id, tenant_membership_id, user_id

**Indexes**
- `company_memberships_one_active`: `CREATE UNIQUE INDEX company_memberships_one_active ON core.company_memberships USING btree (tenant_id, company_id, user_id) WHERE (status = 'active'::text)`
- `company_memberships_pkey`: `CREATE UNIQUE INDEX company_memberships_pkey ON core.company_memberships USING btree (id)`
- `company_memberships_user_status_idx`: `CREATE INDEX company_memberships_user_status_idx ON core.company_memberships USING btree (user_id, status)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.company_settings

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `tenant_id` | uuid | NO | — |
| `company_id` | uuid | NO | — |
| `setting_definition_id` | uuid | NO | — |
| `value` | jsonb | NO | — |
| `updated_at` | timestamp with time zone | NO | now() |
| `updated_by_user_id` | uuid | YES | — |

**Constraints**
- CHECK `17660_18526_1_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18526_2_not_null`: company_id IS NOT NULL
- CHECK `17660_18526_3_not_null`: setting_definition_id IS NOT NULL
- CHECK `17660_18526_4_not_null`: value IS NOT NULL
- CHECK `17660_18526_5_not_null`: updated_at IS NOT NULL
- PRIMARY KEY `company_settings_pkey`: tenant_id, company_id, setting_definition_id
- FOREIGN KEY `company_settings_setting_definition_id_fkey`: setting_definition_id
- FOREIGN KEY `company_settings_tenant_id_company_id_fkey`: tenant_id, company_id
- FOREIGN KEY `company_settings_updated_by_user_id_fkey`: updated_by_user_id

**Indexes**
- `company_settings_pkey`: `CREATE UNIQUE INDEX company_settings_pkey ON core.company_settings USING btree (tenant_id, company_id, setting_definition_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.dictionary_definitions

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `dictionary_code` | text | NO | — |
| `name` | text | NO | — |
| `description` | text | YES | — |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18572_1_not_null`: id IS NOT NULL
- CHECK `17660_18572_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18572_3_not_null`: dictionary_code IS NOT NULL
- CHECK `17660_18572_4_not_null`: name IS NOT NULL
- CHECK `17660_18572_6_not_null`: status IS NOT NULL
- CHECK `17660_18572_7_not_null`: created_at IS NOT NULL
- CHECK `dictionary_definitions_dictionary_code_check`: ((dictionary_code = lower(dictionary_code)) AND (dictionary_code ~ '^[a-z][a-z0-9_]*$'::text))
- CHECK `dictionary_definitions_name_check`: (length(TRIM(BOTH FROM name)) > 0)
- PRIMARY KEY `dictionary_definitions_pkey`: id
- CHECK `dictionary_definitions_status_check`: (status = ANY (ARRAY['active'::text, 'inactive'::text, 'archived'::text]))
- UNIQUE `dictionary_definitions_tenant_id_dictionary_code_key`: tenant_id, dictionary_code
- FOREIGN KEY `dictionary_definitions_tenant_id_fkey`: tenant_id
- UNIQUE `dictionary_definitions_tenant_id_id_key`: tenant_id, id

**Indexes**
- `dictionary_definitions_pkey`: `CREATE UNIQUE INDEX dictionary_definitions_pkey ON core.dictionary_definitions USING btree (id)`
- `dictionary_definitions_tenant_id_dictionary_code_key`: `CREATE UNIQUE INDEX dictionary_definitions_tenant_id_dictionary_code_key ON core.dictionary_definitions USING btree (tenant_id, dictionary_code)`
- `dictionary_definitions_tenant_id_id_key`: `CREATE UNIQUE INDEX dictionary_definitions_tenant_id_id_key ON core.dictionary_definitions USING btree (tenant_id, id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.dictionary_scopes

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `dictionary_id` | uuid | NO | — |
| `scope_type` | text | NO | — |
| `company_id` | uuid | YES | — |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18630_1_not_null`: id IS NOT NULL
- CHECK `17660_18630_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18630_3_not_null`: dictionary_id IS NOT NULL
- CHECK `17660_18630_4_not_null`: scope_type IS NOT NULL
- CHECK `17660_18630_6_not_null`: created_at IS NOT NULL
- CHECK `dictionary_scopes_check`: (((scope_type = 'tenant'::text) AND (company_id IS NULL)) OR ((scope_type = 'company'::text) AND (company_id IS NOT NULL)))
- PRIMARY KEY `dictionary_scopes_pkey`: id
- CHECK `dictionary_scopes_scope_type_check`: (scope_type = ANY (ARRAY['tenant'::text, 'company'::text]))
- FOREIGN KEY `dictionary_scopes_tenant_id_company_id_fkey`: tenant_id, company_id
- FOREIGN KEY `dictionary_scopes_tenant_id_dictionary_id_fkey`: tenant_id, dictionary_id
- UNIQUE `dictionary_scopes_tenant_id_dictionary_id_scope_type_compan_key`: tenant_id, dictionary_id, scope_type, company_id

**Indexes**
- `dictionary_scopes_pkey`: `CREATE UNIQUE INDEX dictionary_scopes_pkey ON core.dictionary_scopes USING btree (id)`
- `dictionary_scopes_tenant_id_dictionary_id_scope_type_compan_key`: `CREATE UNIQUE INDEX dictionary_scopes_tenant_id_dictionary_id_scope_type_compan_key ON core.dictionary_scopes USING btree (tenant_id, dictionary_id, scope_type, company_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.dictionary_translations

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `tenant_id` | uuid | NO | — |
| `dictionary_id` | uuid | NO | — |
| `dictionary_value_id` | uuid | NO | — |
| `locale` | text | NO | — |
| `label` | text | NO | — |
| `description` | text | YES | — |

**Constraints**
- CHECK `17660_18616_1_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18616_2_not_null`: dictionary_id IS NOT NULL
- CHECK `17660_18616_3_not_null`: dictionary_value_id IS NOT NULL
- CHECK `17660_18616_4_not_null`: locale IS NOT NULL
- CHECK `17660_18616_5_not_null`: label IS NOT NULL
- CHECK `dictionary_translations_label_check`: (length(TRIM(BOTH FROM label)) > 0)
- CHECK `dictionary_translations_locale_check`: (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'::text)
- PRIMARY KEY `dictionary_translations_pkey`: tenant_id, dictionary_value_id, locale
- FOREIGN KEY `dictionary_translations_tenant_id_dictionary_id_dictionary_fkey`: tenant_id, dictionary_id, dictionary_value_id

**Indexes**
- `dictionary_translations_pkey`: `CREATE UNIQUE INDEX dictionary_translations_pkey ON core.dictionary_translations USING btree (tenant_id, dictionary_value_id, locale)`
- `idx_dictionary_translations_locale`: `CREATE INDEX idx_dictionary_translations_locale ON core.dictionary_translations USING btree (tenant_id, locale, dictionary_value_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.dictionary_values

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `dictionary_id` | uuid | NO | — |
| `value_code` | text | NO | — |
| `sort_order` | integer | NO | 0 |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18594_1_not_null`: id IS NOT NULL
- CHECK `17660_18594_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18594_3_not_null`: dictionary_id IS NOT NULL
- CHECK `17660_18594_4_not_null`: value_code IS NOT NULL
- CHECK `17660_18594_5_not_null`: sort_order IS NOT NULL
- CHECK `17660_18594_6_not_null`: status IS NOT NULL
- CHECK `17660_18594_7_not_null`: created_at IS NOT NULL
- PRIMARY KEY `dictionary_values_pkey`: id
- CHECK `dictionary_values_status_check`: (status = ANY (ARRAY['active'::text, 'inactive'::text, 'archived'::text]))
- FOREIGN KEY `dictionary_values_tenant_id_dictionary_id_fkey`: tenant_id, dictionary_id
- UNIQUE `dictionary_values_tenant_id_dictionary_id_id_key`: tenant_id, dictionary_id, id
- UNIQUE `dictionary_values_tenant_id_dictionary_id_value_code_key`: tenant_id, dictionary_id, value_code
- CHECK `dictionary_values_value_code_check`: ((value_code = lower(value_code)) AND (value_code ~ '^[a-z0-9][a-z0-9_-]*$'::text))

**Indexes**
- `dictionary_values_pkey`: `CREATE UNIQUE INDEX dictionary_values_pkey ON core.dictionary_values USING btree (id)`
- `dictionary_values_tenant_id_dictionary_id_id_key`: `CREATE UNIQUE INDEX dictionary_values_tenant_id_dictionary_id_id_key ON core.dictionary_values USING btree (tenant_id, dictionary_id, id)`
- `dictionary_values_tenant_id_dictionary_id_value_code_key`: `CREATE UNIQUE INDEX dictionary_values_tenant_id_dictionary_id_value_code_key ON core.dictionary_values USING btree (tenant_id, dictionary_id, value_code)`
- `idx_dictionary_values_lookup`: `CREATE INDEX idx_dictionary_values_lookup ON core.dictionary_values USING btree (tenant_id, dictionary_id, status, sort_order)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.organizational_unit_types

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `code` | text | NO | — |
| `name` | text | NO | — |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18052_1_not_null`: id IS NOT NULL
- CHECK `17660_18052_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18052_3_not_null`: code IS NOT NULL
- CHECK `17660_18052_4_not_null`: name IS NOT NULL
- CHECK `17660_18052_5_not_null`: status IS NOT NULL
- CHECK `17660_18052_6_not_null`: created_at IS NOT NULL
- CHECK `organizational_unit_types_code_check`: ((code = lower(code)) AND (code ~ '^[a-z0-9][a-z0-9_-]*$'::text))
- CHECK `organizational_unit_types_name_check`: (length(TRIM(BOTH FROM name)) > 0)
- PRIMARY KEY `organizational_unit_types_pkey`: id
- CHECK `organizational_unit_types_status_check`: (status = ANY (ARRAY['active'::text, 'inactive'::text]))
- UNIQUE `organizational_unit_types_tenant_id_code_key`: tenant_id, code
- FOREIGN KEY `organizational_unit_types_tenant_id_fkey`: tenant_id
- UNIQUE `organizational_unit_types_tenant_id_id_key`: tenant_id, id

**Indexes**
- `organizational_unit_types_pkey`: `CREATE UNIQUE INDEX organizational_unit_types_pkey ON core.organizational_unit_types USING btree (id)`
- `organizational_unit_types_tenant_id_code_key`: `CREATE UNIQUE INDEX organizational_unit_types_tenant_id_code_key ON core.organizational_unit_types USING btree (tenant_id, code)`
- `organizational_unit_types_tenant_id_id_key`: `CREATE UNIQUE INDEX organizational_unit_types_tenant_id_id_key ON core.organizational_unit_types USING btree (tenant_id, id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.organizational_units

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `unit_type_id` | uuid | NO | — |
| `parent_unit_id` | uuid | YES | — |
| `company_id` | uuid | YES | — |
| `code` | text | NO | — |
| `name` | text | NO | — |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18074_10_not_null`: updated_at IS NOT NULL
- CHECK `17660_18074_1_not_null`: id IS NOT NULL
- CHECK `17660_18074_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18074_3_not_null`: unit_type_id IS NOT NULL
- CHECK `17660_18074_6_not_null`: code IS NOT NULL
- CHECK `17660_18074_7_not_null`: name IS NOT NULL
- CHECK `17660_18074_8_not_null`: status IS NOT NULL
- CHECK `17660_18074_9_not_null`: created_at IS NOT NULL
- CHECK `organizational_units_check`: ((parent_unit_id IS NULL) OR (parent_unit_id <> id))
- CHECK `organizational_units_code_check`: ((code = lower(code)) AND (code ~ '^[a-z0-9][a-z0-9_-]*$'::text))
- CHECK `organizational_units_name_check`: (length(TRIM(BOTH FROM name)) > 0)
- PRIMARY KEY `organizational_units_pkey`: id
- CHECK `organizational_units_status_check`: (status = ANY (ARRAY['active'::text, 'inactive'::text, 'archived'::text]))
- UNIQUE `organizational_units_tenant_id_code_key`: tenant_id, code
- FOREIGN KEY `organizational_units_tenant_id_company_id_fkey`: tenant_id, company_id
- FOREIGN KEY `organizational_units_tenant_id_fkey`: tenant_id
- UNIQUE `organizational_units_tenant_id_id_key`: tenant_id, id
- FOREIGN KEY `organizational_units_tenant_id_parent_unit_id_fkey`: tenant_id, parent_unit_id
- FOREIGN KEY `organizational_units_tenant_id_unit_type_id_fkey`: tenant_id, unit_type_id

**Indexes**
- `organizational_units_company_idx`: `CREATE INDEX organizational_units_company_idx ON core.organizational_units USING btree (tenant_id, company_id)`
- `organizational_units_parent_idx`: `CREATE INDEX organizational_units_parent_idx ON core.organizational_units USING btree (tenant_id, parent_unit_id)`
- `organizational_units_pkey`: `CREATE UNIQUE INDEX organizational_units_pkey ON core.organizational_units USING btree (id)`
- `organizational_units_tenant_id_code_key`: `CREATE UNIQUE INDEX organizational_units_tenant_id_code_key ON core.organizational_units USING btree (tenant_id, code)`
- `organizational_units_tenant_id_id_key`: `CREATE UNIQUE INDEX organizational_units_tenant_id_id_key ON core.organizational_units USING btree (tenant_id, id)`

**Policies**
- None returned.

**Triggers**
- `trg_prevent_organizational_unit_cycles` (BEFORE INSERT): `EXECUTE FUNCTION core.prevent_organizational_unit_cycles()`
- `trg_prevent_organizational_unit_cycles` (BEFORE UPDATE): `EXECUTE FUNCTION core.prevent_organizational_unit_cycles()`
- `trg_protect_org_unit_scope` (BEFORE UPDATE): `EXECUTE FUNCTION hr.protect_org_unit_scope()`

### core.permissions

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `code` | text | NO | — |
| `module_code` | text | NO | — |
| `description` | text | NO | — |
| `is_sensitive` | boolean | NO | false |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18140_1_not_null`: id IS NOT NULL
- CHECK `17660_18140_2_not_null`: code IS NOT NULL
- CHECK `17660_18140_3_not_null`: module_code IS NOT NULL
- CHECK `17660_18140_4_not_null`: description IS NOT NULL
- CHECK `17660_18140_5_not_null`: is_sensitive IS NOT NULL
- CHECK `17660_18140_6_not_null`: status IS NOT NULL
- CHECK `17660_18140_7_not_null`: created_at IS NOT NULL
- CHECK `permissions_code_check`: ((code = lower(code)) AND (code ~ '^[a-z][a-z0-9]*([.][a-z][a-z0-9_]*)+$'::text))
- UNIQUE `permissions_code_key`: code
- CHECK `permissions_description_check`: (length(TRIM(BOTH FROM description)) > 0)
- CHECK `permissions_module_code_check`: ((module_code = lower(module_code)) AND (module_code ~ '^[a-z][a-z0-9_]*$'::text))
- PRIMARY KEY `permissions_pkey`: id
- CHECK `permissions_status_check`: (status = ANY (ARRAY['active'::text, 'deprecated'::text]))

**Indexes**
- `permissions_code_key`: `CREATE UNIQUE INDEX permissions_code_key ON core.permissions USING btree (code)`
- `permissions_pkey`: `CREATE UNIQUE INDEX permissions_pkey ON core.permissions USING btree (id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.role_assignment_events

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `role_assignment_id` | uuid | NO | — |
| `event_type` | text | NO | — |
| `actor_user_id` | uuid | YES | — |
| `event_at` | timestamp with time zone | NO | now() |
| `reason` | text | YES | — |
| `details` | jsonb | NO | '{}'::jsonb |

**Constraints**
- CHECK `17660_18253_1_not_null`: id IS NOT NULL
- CHECK `17660_18253_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18253_3_not_null`: role_assignment_id IS NOT NULL
- CHECK `17660_18253_4_not_null`: event_type IS NOT NULL
- CHECK `17660_18253_6_not_null`: event_at IS NOT NULL
- CHECK `17660_18253_8_not_null`: details IS NOT NULL
- FOREIGN KEY `role_assignment_events_actor_user_id_fkey`: actor_user_id
- CHECK `role_assignment_events_event_type_check`: (event_type = ANY (ARRAY['created'::text, 'revoked'::text, 'expired'::text, 'reinstated'::text]))
- PRIMARY KEY `role_assignment_events_pkey`: id
- FOREIGN KEY `role_assignment_events_role_assignment_id_fkey`: role_assignment_id
- FOREIGN KEY `role_assignment_events_tenant_assignment_fkey`: tenant_id, role_assignment_id
- FOREIGN KEY `role_assignment_events_tenant_id_fkey`: tenant_id

**Indexes**
- `idx_role_assignment_events_tenant_time`: `CREATE INDEX idx_role_assignment_events_tenant_time ON core.role_assignment_events USING btree (tenant_id, event_at DESC)`
- `role_assignment_events_pkey`: `CREATE UNIQUE INDEX role_assignment_events_pkey ON core.role_assignment_events USING btree (id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.role_assignments

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `role_id` | uuid | NO | — |
| `tenant_membership_id` | uuid | NO | — |
| `scope_type` | text | NO | — |
| `company_id` | uuid | YES | — |
| `organizational_unit_id` | uuid | YES | — |
| `status` | text | NO | 'active'::text |
| `valid_from` | timestamp with time zone | NO | now() |
| `valid_until` | timestamp with time zone | YES | — |
| `assigned_by_user_id` | uuid | YES | — |
| `created_at` | timestamp with time zone | NO | now() |
| `revoked_at` | timestamp with time zone | YES | — |
| `revoked_by_user_id` | uuid | YES | — |

**Constraints**
- CHECK `17660_18200_12_not_null`: created_at IS NOT NULL
- CHECK `17660_18200_1_not_null`: id IS NOT NULL
- CHECK `17660_18200_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18200_3_not_null`: role_id IS NOT NULL
- CHECK `17660_18200_4_not_null`: tenant_membership_id IS NOT NULL
- CHECK `17660_18200_5_not_null`: scope_type IS NOT NULL
- CHECK `17660_18200_8_not_null`: status IS NOT NULL
- CHECK `17660_18200_9_not_null`: valid_from IS NOT NULL
- FOREIGN KEY `role_assignments_assigned_by_user_id_fkey`: assigned_by_user_id
- CHECK `role_assignments_check`: ((valid_until IS NULL) OR (valid_until > valid_from))
- CHECK `role_assignments_check1`: (((scope_type = 'tenant'::text) AND (company_id IS NULL) AND (organizational_unit_id IS NULL)) OR ((scope_type = 'company'::text) AND (company_id IS NOT NULL) AND (organizational_unit_id IS NULL)) OR ((scope_type = 'organizational_unit'::text) AND (company_id IS NOT NULL) AND (organizational_unit_id IS NOT NULL)))
- CHECK `role_assignments_check2`: (((status = 'revoked'::text) AND (revoked_at IS NOT NULL)) OR ((status <> 'revoked'::text) AND (revoked_at IS NULL)))
- PRIMARY KEY `role_assignments_pkey`: id
- FOREIGN KEY `role_assignments_revoked_by_user_id_fkey`: revoked_by_user_id
- CHECK `role_assignments_scope_type_check`: (scope_type = ANY (ARRAY['tenant'::text, 'company'::text, 'organizational_unit'::text]))
- CHECK `role_assignments_status_check`: (status = ANY (ARRAY['active'::text, 'revoked'::text, 'expired'::text]))
- FOREIGN KEY `role_assignments_tenant_id_company_id_fkey`: tenant_id, company_id
- UNIQUE `role_assignments_tenant_id_id_key`: tenant_id, id
- FOREIGN KEY `role_assignments_tenant_id_organizational_unit_id_fkey`: tenant_id, organizational_unit_id
- FOREIGN KEY `role_assignments_tenant_id_role_id_fkey`: tenant_id, role_id
- FOREIGN KEY `role_assignments_tenant_id_tenant_membership_id_fkey`: tenant_id, tenant_membership_id

**Indexes**
- `role_assignments_company_scope_idx`: `CREATE INDEX role_assignments_company_scope_idx ON core.role_assignments USING btree (tenant_id, company_id, status) WHERE (company_id IS NOT NULL)`
- `role_assignments_membership_status_idx`: `CREATE INDEX role_assignments_membership_status_idx ON core.role_assignments USING btree (tenant_id, tenant_membership_id, status)`
- `role_assignments_one_active_company_role`: `CREATE UNIQUE INDEX role_assignments_one_active_company_role ON core.role_assignments USING btree (tenant_id, tenant_membership_id, role_id, company_id) WHERE ((status = 'active'::text) AND (scope_type = 'company'::text))`
- `role_assignments_pkey`: `CREATE UNIQUE INDEX role_assignments_pkey ON core.role_assignments USING btree (id)`
- `role_assignments_tenant_id_id_key`: `CREATE UNIQUE INDEX role_assignments_tenant_id_id_key ON core.role_assignments USING btree (tenant_id, id)`
- `role_assignments_unit_scope_idx`: `CREATE INDEX role_assignments_unit_scope_idx ON core.role_assignments USING btree (tenant_id, organizational_unit_id, status) WHERE (organizational_unit_id IS NOT NULL)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.role_delegation_events

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `delegation_id` | uuid | NO | — |
| `event_type` | text | NO | — |
| `actor_user_id` | uuid | YES | — |
| `event_at` | timestamp with time zone | NO | now() |
| `reason` | text | YES | — |
| `details` | jsonb | NO | '{}'::jsonb |

**Constraints**
- CHECK `17660_18347_1_not_null`: id IS NOT NULL
- CHECK `17660_18347_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18347_3_not_null`: delegation_id IS NOT NULL
- CHECK `17660_18347_4_not_null`: event_type IS NOT NULL
- CHECK `17660_18347_6_not_null`: event_at IS NOT NULL
- CHECK `17660_18347_8_not_null`: details IS NOT NULL
- FOREIGN KEY `role_delegation_events_actor_user_id_fkey`: actor_user_id
- FOREIGN KEY `role_delegation_events_delegation_id_fkey`: delegation_id
- CHECK `role_delegation_events_event_type_check`: (event_type = ANY (ARRAY['created'::text, 'activated'::text, 'revoked'::text, 'expired'::text, 'modified'::text]))
- PRIMARY KEY `role_delegation_events_pkey`: id
- FOREIGN KEY `role_delegation_events_tenant_delegation_fkey`: tenant_id, delegation_id
- FOREIGN KEY `role_delegation_events_tenant_id_fkey`: tenant_id

**Indexes**
- `idx_role_delegation_events_tenant_time`: `CREATE INDEX idx_role_delegation_events_tenant_time ON core.role_delegation_events USING btree (tenant_id, event_at DESC)`
- `role_delegation_events_pkey`: `CREATE UNIQUE INDEX role_delegation_events_pkey ON core.role_delegation_events USING btree (id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.role_delegation_permissions

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `tenant_id` | uuid | NO | — |
| `delegation_id` | uuid | NO | — |
| `permission_id` | uuid | NO | — |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18326_1_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18326_2_not_null`: delegation_id IS NOT NULL
- CHECK `17660_18326_3_not_null`: permission_id IS NOT NULL
- CHECK `17660_18326_4_not_null`: created_at IS NOT NULL
- FOREIGN KEY `role_delegation_permissions_delegation_id_fkey`: delegation_id
- FOREIGN KEY `role_delegation_permissions_permission_id_fkey`: permission_id
- PRIMARY KEY `role_delegation_permissions_pkey`: tenant_id, delegation_id, permission_id
- FOREIGN KEY `role_delegation_permissions_tenant_delegation_fkey`: tenant_id, delegation_id
- FOREIGN KEY `role_delegation_permissions_tenant_id_fkey`: tenant_id

**Indexes**
- `role_delegation_permissions_pkey`: `CREATE UNIQUE INDEX role_delegation_permissions_pkey ON core.role_delegation_permissions USING btree (tenant_id, delegation_id, permission_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.role_delegations

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `delegator_user_id` | uuid | NO | — |
| `delegate_user_id` | uuid | NO | — |
| `scope_type` | text | NO | — |
| `company_id` | uuid | YES | — |
| `organizational_unit_id` | uuid | YES | — |
| `valid_from` | timestamp with time zone | NO | now() |
| `valid_until` | timestamp with time zone | NO | — |
| `status` | text | NO | 'draft'::text |
| `reason` | text | NO | — |
| `created_at` | timestamp with time zone | NO | now() |
| `revoked_at` | timestamp with time zone | YES | — |
| `revoked_by_user_id` | uuid | YES | — |

**Constraints**
- CHECK `17660_18279_10_not_null`: status IS NOT NULL
- CHECK `17660_18279_11_not_null`: reason IS NOT NULL
- CHECK `17660_18279_12_not_null`: created_at IS NOT NULL
- CHECK `17660_18279_1_not_null`: id IS NOT NULL
- CHECK `17660_18279_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18279_3_not_null`: delegator_user_id IS NOT NULL
- CHECK `17660_18279_4_not_null`: delegate_user_id IS NOT NULL
- CHECK `17660_18279_5_not_null`: scope_type IS NOT NULL
- CHECK `17660_18279_8_not_null`: valid_from IS NOT NULL
- CHECK `17660_18279_9_not_null`: valid_until IS NOT NULL
- CHECK `role_delegations_check`: (delegator_user_id <> delegate_user_id)
- CHECK `role_delegations_check1`: (valid_until > valid_from)
- CHECK `role_delegations_check2`: (((scope_type = 'tenant'::text) AND (company_id IS NULL) AND (organizational_unit_id IS NULL)) OR ((scope_type = 'company'::text) AND (company_id IS NOT NULL) AND (organizational_unit_id IS NULL)) OR ((scope_type = 'organizational_unit'::text) AND (company_id IS NULL) AND (organizational_unit_id IS NOT NULL)))
- FOREIGN KEY `role_delegations_delegate_user_id_fkey`: delegate_user_id
- FOREIGN KEY `role_delegations_delegator_user_id_fkey`: delegator_user_id
- PRIMARY KEY `role_delegations_pkey`: id
- CHECK `role_delegations_reason_check`: (length(TRIM(BOTH FROM reason)) > 0)
- FOREIGN KEY `role_delegations_revoked_by_user_id_fkey`: revoked_by_user_id
- CHECK `role_delegations_scope_type_check`: (scope_type = ANY (ARRAY['tenant'::text, 'company'::text, 'organizational_unit'::text]))
- CHECK `role_delegations_status_check`: (status = ANY (ARRAY['draft'::text, 'active'::text, 'revoked'::text, 'expired'::text]))
- FOREIGN KEY `role_delegations_tenant_id_company_id_fkey`: tenant_id, company_id
- FOREIGN KEY `role_delegations_tenant_id_fkey`: tenant_id
- UNIQUE `role_delegations_tenant_id_id_key`: tenant_id, id
- FOREIGN KEY `role_delegations_tenant_id_organizational_unit_id_fkey`: tenant_id, organizational_unit_id

**Indexes**
- `idx_role_delegations_active_lookup`: `CREATE INDEX idx_role_delegations_active_lookup ON core.role_delegations USING btree (tenant_id, delegate_user_id, status, valid_from, valid_until)`
- `role_delegations_pkey`: `CREATE UNIQUE INDEX role_delegations_pkey ON core.role_delegations USING btree (id)`
- `role_delegations_tenant_id_id_key`: `CREATE UNIQUE INDEX role_delegations_tenant_id_id_key ON core.role_delegations USING btree (tenant_id, id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.role_permissions

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `tenant_id` | uuid | NO | — |
| `role_id` | uuid | NO | — |
| `permission_id` | uuid | NO | — |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18184_1_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18184_2_not_null`: role_id IS NOT NULL
- CHECK `17660_18184_3_not_null`: permission_id IS NOT NULL
- CHECK `17660_18184_4_not_null`: created_at IS NOT NULL
- FOREIGN KEY `role_permissions_permission_id_fkey`: permission_id
- PRIMARY KEY `role_permissions_pkey`: tenant_id, role_id, permission_id
- FOREIGN KEY `role_permissions_tenant_id_role_id_fkey`: tenant_id, role_id

**Indexes**
- `role_permissions_permission_idx`: `CREATE INDEX role_permissions_permission_idx ON core.role_permissions USING btree (permission_id)`
- `role_permissions_pkey`: `CREATE UNIQUE INDEX role_permissions_pkey ON core.role_permissions USING btree (tenant_id, role_id, permission_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.roles

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `code` | text | NO | — |
| `name` | text | NO | — |
| `description` | text | YES | — |
| `scope_type` | text | NO | — |
| `version` | integer | NO | 1 |
| `status` | text | NO | 'draft'::text |
| `is_system` | boolean | NO | false |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18157_10_not_null`: created_at IS NOT NULL
- CHECK `17660_18157_11_not_null`: updated_at IS NOT NULL
- CHECK `17660_18157_1_not_null`: id IS NOT NULL
- CHECK `17660_18157_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18157_3_not_null`: code IS NOT NULL
- CHECK `17660_18157_4_not_null`: name IS NOT NULL
- CHECK `17660_18157_6_not_null`: scope_type IS NOT NULL
- CHECK `17660_18157_7_not_null`: version IS NOT NULL
- CHECK `17660_18157_8_not_null`: status IS NOT NULL
- CHECK `17660_18157_9_not_null`: is_system IS NOT NULL
- CHECK `roles_code_check`: ((code = lower(code)) AND (code ~ '^[a-z0-9][a-z0-9_-]*$'::text))
- CHECK `roles_name_check`: (length(TRIM(BOTH FROM name)) > 0)
- PRIMARY KEY `roles_pkey`: id
- CHECK `roles_scope_type_check`: (scope_type = ANY (ARRAY['tenant'::text, 'company'::text, 'organizational_unit'::text]))
- CHECK `roles_status_check`: (status = ANY (ARRAY['draft'::text, 'active'::text, 'deprecated'::text, 'archived'::text]))
- UNIQUE `roles_tenant_id_code_key`: tenant_id, code
- FOREIGN KEY `roles_tenant_id_fkey`: tenant_id
- UNIQUE `roles_tenant_id_id_key`: tenant_id, id
- CHECK `roles_version_check`: (version > 0)

**Indexes**
- `roles_pkey`: `CREATE UNIQUE INDEX roles_pkey ON core.roles USING btree (id)`
- `roles_tenant_id_code_key`: `CREATE UNIQUE INDEX roles_tenant_id_code_key ON core.roles USING btree (tenant_id, code)`
- `roles_tenant_id_id_key`: `CREATE UNIQUE INDEX roles_tenant_id_id_key ON core.roles USING btree (tenant_id, id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.setting_definitions

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `setting_key` | text | NO | — |
| `description` | text | NO | — |
| `value_type` | text | NO | — |
| `default_value` | jsonb | YES | — |
| `allowed_scopes` | ARRAY | NO | ARRAY['tenant'::text, 'company'::text, 'user'::text] |
| `is_sensitive` | boolean | NO | false |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18466_1_not_null`: id IS NOT NULL
- CHECK `17660_18466_2_not_null`: setting_key IS NOT NULL
- CHECK `17660_18466_3_not_null`: description IS NOT NULL
- CHECK `17660_18466_4_not_null`: value_type IS NOT NULL
- CHECK `17660_18466_6_not_null`: allowed_scopes IS NOT NULL
- CHECK `17660_18466_7_not_null`: is_sensitive IS NOT NULL
- CHECK `17660_18466_8_not_null`: status IS NOT NULL
- CHECK `17660_18466_9_not_null`: created_at IS NOT NULL
- CHECK `setting_definitions_allowed_scopes_check`: (cardinality(allowed_scopes) > 0)
- CHECK `setting_definitions_allowed_scopes_check1`: (allowed_scopes <@ ARRAY['system'::text, 'tenant'::text, 'company'::text, 'user'::text])
- PRIMARY KEY `setting_definitions_pkey`: id
- CHECK `setting_definitions_setting_key_check`: (length(TRIM(BOTH FROM setting_key)) > 0)
- UNIQUE `setting_definitions_setting_key_key`: setting_key
- CHECK `setting_definitions_status_check`: (status = ANY (ARRAY['active'::text, 'deprecated'::text]))
- CHECK `setting_definitions_value_type_check`: (value_type = ANY (ARRAY['string'::text, 'number'::text, 'boolean'::text, 'json'::text, 'date'::text]))

**Indexes**
- `setting_definitions_pkey`: `CREATE UNIQUE INDEX setting_definitions_pkey ON core.setting_definitions USING btree (id)`
- `setting_definitions_setting_key_key`: `CREATE UNIQUE INDEX setting_definitions_setting_key_key ON core.setting_definitions USING btree (setting_key)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.system_settings

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `setting_definition_id` | uuid | NO | — |
| `value` | jsonb | NO | — |
| `updated_at` | timestamp with time zone | NO | now() |
| `updated_by_user_id` | uuid | YES | — |

**Constraints**
- CHECK `17660_18485_1_not_null`: setting_definition_id IS NOT NULL
- CHECK `17660_18485_2_not_null`: value IS NOT NULL
- CHECK `17660_18485_3_not_null`: updated_at IS NOT NULL
- PRIMARY KEY `system_settings_pkey`: setting_definition_id
- FOREIGN KEY `system_settings_setting_definition_id_fkey`: setting_definition_id
- FOREIGN KEY `system_settings_updated_by_user_id_fkey`: updated_by_user_id

**Indexes**
- `system_settings_pkey`: `CREATE UNIQUE INDEX system_settings_pkey ON core.system_settings USING btree (setting_definition_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.tenant_memberships

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `user_id` | uuid | NO | — |
| `status` | text | NO | 'invited'::text |
| `joined_at` | timestamp with time zone | YES | — |
| `ended_at` | timestamp with time zone | YES | — |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_17788_1_not_null`: id IS NOT NULL
- CHECK `17660_17788_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_17788_3_not_null`: user_id IS NOT NULL
- CHECK `17660_17788_4_not_null`: status IS NOT NULL
- CHECK `17660_17788_7_not_null`: created_at IS NOT NULL
- CHECK `tenant_memberships_check`: ((ended_at IS NULL) OR (joined_at IS NULL) OR (ended_at >= joined_at))
- PRIMARY KEY `tenant_memberships_pkey`: id
- CHECK `tenant_memberships_status_check`: (status = ANY (ARRAY['invited'::text, 'active'::text, 'suspended'::text, 'revoked'::text, 'ended'::text]))
- FOREIGN KEY `tenant_memberships_tenant_id_fkey`: tenant_id
- UNIQUE `tenant_memberships_tenant_id_id_key`: tenant_id, id
- UNIQUE `tenant_memberships_tenant_id_id_user_id_key`: tenant_id, id, user_id
- FOREIGN KEY `tenant_memberships_user_id_fkey`: user_id

**Indexes**
- `tenant_memberships_one_active`: `CREATE UNIQUE INDEX tenant_memberships_one_active ON core.tenant_memberships USING btree (tenant_id, user_id) WHERE (status = 'active'::text)`
- `tenant_memberships_pkey`: `CREATE UNIQUE INDEX tenant_memberships_pkey ON core.tenant_memberships USING btree (id)`
- `tenant_memberships_tenant_id_id_key`: `CREATE UNIQUE INDEX tenant_memberships_tenant_id_id_key ON core.tenant_memberships USING btree (tenant_id, id)`
- `tenant_memberships_tenant_id_id_user_id_key`: `CREATE UNIQUE INDEX tenant_memberships_tenant_id_id_user_id_key ON core.tenant_memberships USING btree (tenant_id, id, user_id)`
- `tenant_memberships_user_status_idx`: `CREATE INDEX tenant_memberships_user_status_idx ON core.tenant_memberships USING btree (user_id, status)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.tenant_settings

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `tenant_id` | uuid | NO | — |
| `setting_definition_id` | uuid | NO | — |
| `value` | jsonb | NO | — |
| `updated_at` | timestamp with time zone | NO | now() |
| `updated_by_user_id` | uuid | YES | — |

**Constraints**
- CHECK `17660_18503_1_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18503_2_not_null`: setting_definition_id IS NOT NULL
- CHECK `17660_18503_3_not_null`: value IS NOT NULL
- CHECK `17660_18503_4_not_null`: updated_at IS NOT NULL
- PRIMARY KEY `tenant_settings_pkey`: tenant_id, setting_definition_id
- FOREIGN KEY `tenant_settings_setting_definition_id_fkey`: setting_definition_id
- FOREIGN KEY `tenant_settings_tenant_id_fkey`: tenant_id
- FOREIGN KEY `tenant_settings_updated_by_user_id_fkey`: updated_by_user_id

**Indexes**
- `tenant_settings_pkey`: `CREATE UNIQUE INDEX tenant_settings_pkey ON core.tenant_settings USING btree (tenant_id, setting_definition_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.tenants

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `name` | text | NO | — |
| `code` | text | NO | — |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_17675_1_not_null`: id IS NOT NULL
- CHECK `17660_17675_2_not_null`: name IS NOT NULL
- CHECK `17660_17675_3_not_null`: code IS NOT NULL
- CHECK `17660_17675_4_not_null`: status IS NOT NULL
- CHECK `17660_17675_5_not_null`: created_at IS NOT NULL
- CHECK `17660_17675_6_not_null`: updated_at IS NOT NULL
- CHECK `tenants_code_check`: ((code = lower(code)) AND (code ~ '^[a-z0-9][a-z0-9_-]*$'::text))
- UNIQUE `tenants_code_key`: code
- CHECK `tenants_name_check`: (length(TRIM(BOTH FROM name)) > 0)
- PRIMARY KEY `tenants_pkey`: id
- CHECK `tenants_status_check`: (status = ANY (ARRAY['active'::text, 'suspended'::text, 'archived'::text]))

**Indexes**
- `tenants_code_key`: `CREATE UNIQUE INDEX tenants_code_key ON core.tenants USING btree (code)`
- `tenants_pkey`: `CREATE UNIQUE INDEX tenants_pkey ON core.tenants USING btree (id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.unit_company_relationships

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `organizational_unit_id` | uuid | NO | — |
| `company_id` | uuid | NO | — |
| `relationship_type` | text | NO | 'serves'::text |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18115_1_not_null`: id IS NOT NULL
- CHECK `17660_18115_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18115_3_not_null`: organizational_unit_id IS NOT NULL
- CHECK `17660_18115_4_not_null`: company_id IS NOT NULL
- CHECK `17660_18115_5_not_null`: relationship_type IS NOT NULL
- CHECK `17660_18115_6_not_null`: status IS NOT NULL
- CHECK `17660_18115_7_not_null`: created_at IS NOT NULL
- PRIMARY KEY `unit_company_relationships_pkey`: id
- CHECK `unit_company_relationships_relationship_type_check`: (relationship_type = ANY (ARRAY['serves'::text, 'owns'::text, 'coordinates'::text]))
- CHECK `unit_company_relationships_status_check`: (status = ANY (ARRAY['active'::text, 'inactive'::text]))
- FOREIGN KEY `unit_company_relationships_tenant_id_company_id_fkey`: tenant_id, company_id
- FOREIGN KEY `unit_company_relationships_tenant_id_organizational_unit_i_fkey`: tenant_id, organizational_unit_id
- UNIQUE `unit_company_relationships_tenant_id_organizational_unit_id_key`: tenant_id, organizational_unit_id, company_id, relationship_type

**Indexes**
- `unit_company_relationships_pkey`: `CREATE UNIQUE INDEX unit_company_relationships_pkey ON core.unit_company_relationships USING btree (id)`
- `unit_company_relationships_tenant_id_organizational_unit_id_key`: `CREATE UNIQUE INDEX unit_company_relationships_tenant_id_organizational_unit_id_key ON core.unit_company_relationships USING btree (tenant_id, organizational_unit_id, company_id, relationship_type)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.user_login_aliases

- RLS: **enabled**; FORCE RLS: **yes**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `user_id` | uuid | NO | — |
| `login_name` | text | NO | — |
| `auth_email` | text | NO | — |
| `status` | text | NO | 'active'::text |
| `must_change_password` | boolean | NO | true |
| `created_by_user_id` | uuid | YES | — |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18934_10_not_null`: updated_at IS NOT NULL
- CHECK `17660_18934_1_not_null`: id IS NOT NULL
- CHECK `17660_18934_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18934_3_not_null`: user_id IS NOT NULL
- CHECK `17660_18934_4_not_null`: login_name IS NOT NULL
- CHECK `17660_18934_5_not_null`: auth_email IS NOT NULL
- CHECK `17660_18934_6_not_null`: status IS NOT NULL
- CHECK `17660_18934_7_not_null`: must_change_password IS NOT NULL
- CHECK `17660_18934_9_not_null`: created_at IS NOT NULL
- CHECK `user_login_aliases_auth_email_format`: (auth_email = (login_name || '@accounts.nexus.invalid'::text))
- UNIQUE `user_login_aliases_auth_email_key`: auth_email
- FOREIGN KEY `user_login_aliases_created_by_user_id_fkey`: created_by_user_id
- CHECK `user_login_aliases_login_name_format`: ((login_name = lower(login_name)) AND (login_name ~ '^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$'::text) AND (POSITION(('..'::text) IN (login_name)) = 0))
- PRIMARY KEY `user_login_aliases_pkey`: id
- CHECK `user_login_aliases_status_check`: (status = ANY (ARRAY['active'::text, 'blocked'::text]))
- FOREIGN KEY `user_login_aliases_tenant_id_fkey`: tenant_id
- FOREIGN KEY `user_login_aliases_user_id_fkey`: user_id
- UNIQUE `user_login_aliases_user_id_key`: user_id

**Indexes**
- `user_login_aliases_auth_email_key`: `CREATE UNIQUE INDEX user_login_aliases_auth_email_key ON core.user_login_aliases USING btree (auth_email)`
- `user_login_aliases_login_name_uq`: `CREATE UNIQUE INDEX user_login_aliases_login_name_uq ON core.user_login_aliases USING btree (login_name)`
- `user_login_aliases_pkey`: `CREATE UNIQUE INDEX user_login_aliases_pkey ON core.user_login_aliases USING btree (id)`
- `user_login_aliases_user_id_key`: `CREATE UNIQUE INDEX user_login_aliases_user_id_key ON core.user_login_aliases USING btree (user_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.user_person_links

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `user_id` | uuid | NO | — |
| `person_id` | uuid | NO | — |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_17836_1_not_null`: id IS NOT NULL
- CHECK `17660_17836_2_not_null`: tenant_id IS NOT NULL
- CHECK `17660_17836_3_not_null`: user_id IS NOT NULL
- CHECK `17660_17836_4_not_null`: person_id IS NOT NULL
- CHECK `17660_17836_5_not_null`: status IS NOT NULL
- CHECK `17660_17836_6_not_null`: created_at IS NOT NULL
- PRIMARY KEY `user_person_links_pkey`: id
- CHECK `user_person_links_status_check`: (status = ANY (ARRAY['active'::text, 'revoked'::text]))
- FOREIGN KEY `user_person_links_tenant_id_fkey`: tenant_id
- FOREIGN KEY `user_person_links_tenant_id_person_id_fkey`: tenant_id, person_id
- FOREIGN KEY `user_person_links_user_id_fkey`: user_id

**Indexes**
- `user_person_links_one_active_per_person`: `CREATE UNIQUE INDEX user_person_links_one_active_per_person ON core.user_person_links USING btree (tenant_id, person_id) WHERE (status = 'active'::text)`
- `user_person_links_one_active_per_user`: `CREATE UNIQUE INDEX user_person_links_one_active_per_user ON core.user_person_links USING btree (tenant_id, user_id) WHERE (status = 'active'::text)`
- `user_person_links_pkey`: `CREATE UNIQUE INDEX user_person_links_pkey ON core.user_person_links USING btree (id)`
- `user_person_links_user_idx`: `CREATE INDEX user_person_links_user_idx ON core.user_person_links USING btree (user_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.user_profiles

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `user_id` | uuid | NO | — |
| `display_name` | text | YES | — |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_17691_1_not_null`: user_id IS NOT NULL
- CHECK `17660_17691_3_not_null`: status IS NOT NULL
- CHECK `17660_17691_4_not_null`: created_at IS NOT NULL
- CHECK `17660_17691_5_not_null`: updated_at IS NOT NULL
- PRIMARY KEY `user_profiles_pkey`: user_id
- CHECK `user_profiles_status_check`: (status = ANY (ARRAY['active'::text, 'suspended'::text, 'disabled'::text]))
- FOREIGN KEY `user_profiles_user_id_fkey`: user_id

**Indexes**
- `user_profiles_pkey`: `CREATE UNIQUE INDEX user_profiles_pkey ON core.user_profiles USING btree (user_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### core.user_settings

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `tenant_id` | uuid | NO | — |
| `user_id` | uuid | NO | — |
| `setting_definition_id` | uuid | NO | — |
| `value` | jsonb | NO | — |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17660_18549_1_not_null`: tenant_id IS NOT NULL
- CHECK `17660_18549_2_not_null`: user_id IS NOT NULL
- CHECK `17660_18549_3_not_null`: setting_definition_id IS NOT NULL
- CHECK `17660_18549_4_not_null`: value IS NOT NULL
- CHECK `17660_18549_5_not_null`: updated_at IS NOT NULL
- PRIMARY KEY `user_settings_pkey`: tenant_id, user_id, setting_definition_id
- FOREIGN KEY `user_settings_setting_definition_id_fkey`: setting_definition_id
- FOREIGN KEY `user_settings_tenant_id_fkey`: tenant_id
- FOREIGN KEY `user_settings_user_id_fkey`: user_id

**Indexes**
- `user_settings_pkey`: `CREATE UNIQUE INDEX user_settings_pkey ON core.user_settings USING btree (tenant_id, user_id, setting_definition_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### hr.employees

- RLS: **enabled**; FORCE RLS: **yes**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `person_party_id` | uuid | NO | — |
| `employee_number` | text | YES | — |
| `status` | text | NO | 'active'::text |
| `notes` | text | YES | — |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17662_18741_1_not_null`: id IS NOT NULL
- CHECK `17662_18741_2_not_null`: tenant_id IS NOT NULL
- CHECK `17662_18741_3_not_null`: person_party_id IS NOT NULL
- CHECK `17662_18741_5_not_null`: status IS NOT NULL
- CHECK `17662_18741_7_not_null`: created_at IS NOT NULL
- CHECK `17662_18741_8_not_null`: updated_at IS NOT NULL
- CHECK `employees_number_check`: ((employee_number IS NULL) OR (length(TRIM(BOTH FROM employee_number)) > 0))
- UNIQUE `employees_one_per_person`: tenant_id, person_party_id
- FOREIGN KEY `employees_person_fk`: tenant_id, person_party_id
- PRIMARY KEY `employees_pkey`: id
- CHECK `employees_status_check`: (status = ANY (ARRAY['active'::text, 'inactive'::text, 'archived'::text]))
- FOREIGN KEY `employees_tenant_id_fkey`: tenant_id
- UNIQUE `employees_tenant_id_id_key`: tenant_id, id

**Indexes**
- `employees_one_per_person`: `CREATE UNIQUE INDEX employees_one_per_person ON hr.employees USING btree (tenant_id, person_party_id)`
- `employees_pkey`: `CREATE UNIQUE INDEX employees_pkey ON hr.employees USING btree (id)`
- `employees_tenant_id_id_key`: `CREATE UNIQUE INDEX employees_tenant_id_id_key ON hr.employees USING btree (tenant_id, id)`
- `employees_tenant_number_uq`: `CREATE UNIQUE INDEX employees_tenant_number_uq ON hr.employees USING btree (tenant_id, lower(employee_number)) WHERE (employee_number IS NOT NULL)`

**Policies**
- None returned.

**Triggers**
- None returned.

### hr.employment_events

- RLS: **enabled**; FORCE RLS: **yes**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `employment_id` | uuid | NO | — |
| `event_type` | text | NO | — |
| `effective_date` | date | NO | — |
| `previous_values` | jsonb | NO | '{}'::jsonb |
| `new_values` | jsonb | NO | '{}'::jsonb |
| `reason` | text | YES | — |
| `recorded_by_user_id` | uuid | YES | — |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17662_18841_10_not_null`: created_at IS NOT NULL
- CHECK `17662_18841_1_not_null`: id IS NOT NULL
- CHECK `17662_18841_2_not_null`: tenant_id IS NOT NULL
- CHECK `17662_18841_3_not_null`: employment_id IS NOT NULL
- CHECK `17662_18841_4_not_null`: event_type IS NOT NULL
- CHECK `17662_18841_5_not_null`: effective_date IS NOT NULL
- CHECK `17662_18841_6_not_null`: previous_values IS NOT NULL
- CHECK `17662_18841_7_not_null`: new_values IS NOT NULL
- FOREIGN KEY `employment_events_employment_fk`: tenant_id, employment_id
- CHECK `employment_events_new_object`: (jsonb_typeof(new_values) = 'object'::text)
- PRIMARY KEY `employment_events_pkey`: id
- CHECK `employment_events_previous_object`: (jsonb_typeof(previous_values) = 'object'::text)
- FOREIGN KEY `employment_events_recorded_by_fk`: recorded_by_user_id
- FOREIGN KEY `employment_events_tenant_id_fkey`: tenant_id
- CHECK `employment_events_type_check`: (event_type = ANY (ARRAY['hired'::text, 'transferred'::text, 'position_changed'::text, 'status_changed'::text, 'terminated'::text, 'data_corrected'::text]))

**Indexes**
- `employment_events_history_idx`: `CREATE INDEX employment_events_history_idx ON hr.employment_events USING btree (tenant_id, employment_id, effective_date DESC, created_at DESC)`
- `employment_events_pkey`: `CREATE UNIQUE INDEX employment_events_pkey ON hr.employment_events USING btree (id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### hr.employments

- RLS: **enabled**; FORCE RLS: **yes**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `employee_id` | uuid | NO | — |
| `company_id` | uuid | NO | — |
| `organizational_unit_id` | uuid | YES | — |
| `position_id` | uuid | YES | — |
| `employment_type` | text | NO | 'primary'::text |
| `status` | text | NO | 'active'::text |
| `start_date` | date | NO | — |
| `end_date` | date | YES | — |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17662_18796_11_not_null`: created_at IS NOT NULL
- CHECK `17662_18796_12_not_null`: updated_at IS NOT NULL
- CHECK `17662_18796_1_not_null`: id IS NOT NULL
- CHECK `17662_18796_2_not_null`: tenant_id IS NOT NULL
- CHECK `17662_18796_3_not_null`: employee_id IS NOT NULL
- CHECK `17662_18796_4_not_null`: company_id IS NOT NULL
- CHECK `17662_18796_7_not_null`: employment_type IS NOT NULL
- CHECK `17662_18796_8_not_null`: status IS NOT NULL
- CHECK `17662_18796_9_not_null`: start_date IS NOT NULL
- FOREIGN KEY `employments_company_fk`: tenant_id, company_id
- CHECK `employments_dates_check`: ((end_date IS NULL) OR (end_date >= start_date))
- FOREIGN KEY `employments_employee_fk`: tenant_id, employee_id
- PRIMARY KEY `employments_pkey`: id
- FOREIGN KEY `employments_position_fk`: tenant_id, position_id
- CHECK `employments_status_check`: (status = ANY (ARRAY['planned'::text, 'active'::text, 'suspended'::text, 'ended'::text]))
- FOREIGN KEY `employments_tenant_id_fkey`: tenant_id
- UNIQUE `employments_tenant_id_id_key`: tenant_id, id
- CHECK `employments_type_check`: (employment_type = ANY (ARRAY['primary'::text, 'secondary'::text, 'temporary'::text, 'contract'::text]))
- FOREIGN KEY `employments_unit_fk`: tenant_id, organizational_unit_id

**Indexes**
- `employments_company_idx`: `CREATE INDEX employments_company_idx ON hr.employments USING btree (tenant_id, company_id, status)`
- `employments_employee_idx`: `CREATE INDEX employments_employee_idx ON hr.employments USING btree (tenant_id, employee_id)`
- `employments_pkey`: `CREATE UNIQUE INDEX employments_pkey ON hr.employments USING btree (id)`
- `employments_tenant_id_id_key`: `CREATE UNIQUE INDEX employments_tenant_id_id_key ON hr.employments USING btree (tenant_id, id)`
- `employments_unit_idx`: `CREATE INDEX employments_unit_idx ON hr.employments USING btree (tenant_id, organizational_unit_id)`

**Policies**
- None returned.

**Triggers**
- `trg_validate_employment_scope` (BEFORE INSERT): `EXECUTE FUNCTION hr.validate_employment_scope()`
- `trg_validate_employment_scope` (BEFORE UPDATE): `EXECUTE FUNCTION hr.validate_employment_scope()`

### hr.positions

- RLS: **enabled**; FORCE RLS: **yes**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `company_id` | uuid | YES | — |
| `code` | text | NO | — |
| `name` | text | NO | — |
| `description` | text | YES | — |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17662_18769_1_not_null`: id IS NOT NULL
- CHECK `17662_18769_2_not_null`: tenant_id IS NOT NULL
- CHECK `17662_18769_4_not_null`: code IS NOT NULL
- CHECK `17662_18769_5_not_null`: name IS NOT NULL
- CHECK `17662_18769_7_not_null`: status IS NOT NULL
- CHECK `17662_18769_8_not_null`: created_at IS NOT NULL
- CHECK `17662_18769_9_not_null`: updated_at IS NOT NULL
- CHECK `positions_code_check`: ((code = lower(code)) AND (code ~ '^[a-z0-9][a-z0-9_-]*$'::text))
- FOREIGN KEY `positions_company_fk`: tenant_id, company_id
- CHECK `positions_name_check`: (length(TRIM(BOTH FROM name)) > 0)
- PRIMARY KEY `positions_pkey`: id
- CHECK `positions_status_check`: (status = ANY (ARRAY['active'::text, 'inactive'::text, 'archived'::text]))
- FOREIGN KEY `positions_tenant_id_fkey`: tenant_id
- UNIQUE `positions_tenant_id_id_key`: tenant_id, id

**Indexes**
- `positions_pkey`: `CREATE UNIQUE INDEX positions_pkey ON hr.positions USING btree (id)`
- `positions_tenant_company_code_uq`: `CREATE UNIQUE INDEX positions_tenant_company_code_uq ON hr.positions USING btree (tenant_id, COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid), code)`
- `positions_tenant_id_id_key`: `CREATE UNIQUE INDEX positions_tenant_id_id_key ON hr.positions USING btree (tenant_id, id)`

**Policies**
- None returned.

**Triggers**
- `trg_protect_position_scope` (BEFORE UPDATE): `EXECUTE FUNCTION hr.protect_position_scope()`

### parties.organizations

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `tenant_id` | uuid | NO | — |
| `party_id` | uuid | NO | — |
| `legal_name` | text | NO | — |
| `registration_number` | text | YES | — |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17661_17743_1_not_null`: tenant_id IS NOT NULL
- CHECK `17661_17743_2_not_null`: party_id IS NOT NULL
- CHECK `17661_17743_3_not_null`: legal_name IS NOT NULL
- CHECK `17661_17743_5_not_null`: created_at IS NOT NULL
- CHECK `organizations_legal_name_check`: (length(TRIM(BOTH FROM legal_name)) > 0)
- PRIMARY KEY `organizations_pkey`: tenant_id, party_id
- FOREIGN KEY `organizations_tenant_id_party_id_fkey`: tenant_id, party_id

**Indexes**
- `organizations_pkey`: `CREATE UNIQUE INDEX organizations_pkey ON parties.organizations USING btree (tenant_id, party_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### parties.parties

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | uuid | NO | gen_random_uuid() |
| `tenant_id` | uuid | NO | — |
| `party_type` | text | NO | — |
| `display_name` | text | NO | — |
| `status` | text | NO | 'active'::text |
| `created_at` | timestamp with time zone | NO | now() |
| `updated_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17661_17707_1_not_null`: id IS NOT NULL
- CHECK `17661_17707_2_not_null`: tenant_id IS NOT NULL
- CHECK `17661_17707_3_not_null`: party_type IS NOT NULL
- CHECK `17661_17707_4_not_null`: display_name IS NOT NULL
- CHECK `17661_17707_5_not_null`: status IS NOT NULL
- CHECK `17661_17707_6_not_null`: created_at IS NOT NULL
- CHECK `17661_17707_7_not_null`: updated_at IS NOT NULL
- CHECK `parties_display_name_check`: (length(TRIM(BOTH FROM display_name)) > 0)
- CHECK `parties_party_type_check`: (party_type = ANY (ARRAY['person'::text, 'organization'::text]))
- PRIMARY KEY `parties_pkey`: id
- CHECK `parties_status_check`: (status = ANY (ARRAY['active'::text, 'inactive'::text, 'archived'::text]))
- FOREIGN KEY `parties_tenant_id_fkey`: tenant_id
- UNIQUE `parties_tenant_id_id_key`: tenant_id, id

**Indexes**
- `parties_parties_tenant_type_idx`: `CREATE INDEX parties_parties_tenant_type_idx ON parties.parties USING btree (tenant_id, party_type)`
- `parties_pkey`: `CREATE UNIQUE INDEX parties_pkey ON parties.parties USING btree (id)`
- `parties_tenant_id_id_key`: `CREATE UNIQUE INDEX parties_tenant_id_id_key ON parties.parties USING btree (tenant_id, id)`

**Policies**
- None returned.

**Triggers**
- None returned.

### parties.persons

- RLS: **enabled**; FORCE RLS: **no**

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `tenant_id` | uuid | NO | — |
| `party_id` | uuid | NO | — |
| `given_name` | text | NO | — |
| `family_name` | text | NO | — |
| `middle_name` | text | YES | — |
| `created_at` | timestamp with time zone | NO | now() |

**Constraints**
- CHECK `17661_17728_1_not_null`: tenant_id IS NOT NULL
- CHECK `17661_17728_2_not_null`: party_id IS NOT NULL
- CHECK `17661_17728_3_not_null`: given_name IS NOT NULL
- CHECK `17661_17728_4_not_null`: family_name IS NOT NULL
- CHECK `17661_17728_6_not_null`: created_at IS NOT NULL
- CHECK `persons_family_name_check`: (length(TRIM(BOTH FROM family_name)) > 0)
- CHECK `persons_given_name_check`: (length(TRIM(BOTH FROM given_name)) > 0)
- PRIMARY KEY `persons_pkey`: tenant_id, party_id
- FOREIGN KEY `persons_tenant_id_party_id_fkey`: tenant_id, party_id

**Indexes**
- `persons_pkey`: `CREATE UNIQUE INDEX persons_pkey ON parties.persons USING btree (tenant_id, party_id)`

**Policies**
- None returned.

**Triggers**
- None returned.

## Routine inventory

| Schema | Name | Kind | Arguments | Returns | Language | SECURITY DEFINER | Volatility |
|---|---|---|---|---|---|---:|---|
| core | `activate_confirmed_group_memberships` | f | `` | `trigger` | plpgsql | yes | v |
| core | `handle_new_auth_user` | f | `` | `trigger` | plpgsql | yes | v |
| core | `has_permission` | f | `p_tenant_id uuid, p_permission_code text, p_company_id uuid, p_organizational_unit_id uuid` | `boolean` | sql | yes | s |
| core | `prevent_organizational_unit_cycles` | f | `` | `trigger` | plpgsql | yes | v |
| hr | `protect_org_unit_scope` | f | `` | `trigger` | plpgsql | no | v |
| hr | `protect_position_scope` | f | `` | `trigger` | plpgsql | no | v |
| hr | `validate_employment_scope` | f | `` | `trigger` | plpgsql | no | v |
| public | `nexus_add_company_member` | f | `p_tenant_id uuid, p_company_id uuid, p_user_id uuid, p_actor_user_id uuid` | `uuid` | plpgsql | yes | v |
| public | `nexus_assign_company_role` | f | `p_tenant_id uuid, p_company_id uuid, p_user_id uuid, p_role_code text, p_actor_user_id uuid` | `uuid` | plpgsql | yes | v |
| public | `nexus_can_invite_group_user` | f | `p_tenant_id uuid, p_actor_user_id uuid` | `boolean` | sql | yes | s |
| public | `nexus_complete_username_first_login` | f | `p_user_id uuid` | `boolean` | sql | yes | v |
| public | `nexus_get_my_login_security_state` | f | `p_user_id uuid` | `boolean` | sql | yes | s |
| public | `nexus_get_user_context` | f | `p_user_id uuid` | `jsonb` | sql | yes | s |
| public | `nexus_get_user_login_aliases` | f | `p_tenant_id uuid, p_user_ids uuid[]` | `jsonb` | sql | yes | s |
| public | `nexus_hr_create_employee` | f | `p_tenant_id uuid, p_actor_user_id uuid, p_family_name text, p_given_name text, p_middle_name text, p_employee_number text, p_company_id uuid, p_start_date date, p_organizational_unit_id uuid, p_position_id uuid, p_employment_type text` | `jsonb` | plpgsql | yes | v |
| public | `nexus_hr_list_employees` | f | `p_tenant_id uuid, p_actor_user_id uuid, p_company_id uuid` | `jsonb` | plpgsql | yes | v |
| public | `nexus_hr_list_linkable_employees` | f | `p_tenant_id uuid, p_actor_user_id uuid` | `jsonb` | plpgsql | yes | v |
| public | `nexus_list_group_users` | f | `p_tenant_id uuid, p_actor_user_id uuid, p_search_email text` | `jsonb` | plpgsql | yes | s |
| public | `nexus_list_org_unit_types` | f | `p_tenant_id uuid` | `jsonb` | sql | yes | s |
| public | `nexus_manage_org_unit` | f | `p_action text, p_tenant_id uuid, p_actor_user_id uuid, p_unit_id uuid, p_name text, p_code text, p_unit_type_id uuid, p_parent_unit_id uuid, p_company_id uuid` | `jsonb` | plpgsql | yes | v |
| public | `nexus_register_invited_tenant_member` | f | `p_tenant_id uuid, p_user_id uuid` | `uuid` | plpgsql | yes | v |
| public | `nexus_register_username_group_user` | f | `p_tenant_id uuid, p_user_id uuid, p_login_name text, p_auth_email text, p_display_name text, p_company_id uuid, p_employee_id uuid, p_role_code text, p_actor_user_id uuid` | `uuid` | plpgsql | yes | v |

## Backup status
This document is not a portable schema dump. A native schema-only backup still requires a supported PostgreSQL dump/export route. No production schema or data was modified to create this snapshot.
