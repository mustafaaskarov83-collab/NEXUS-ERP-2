# NEXUS ERP 2.0 — Legacy dependency register

Audit date: 2026-12-14  
Supabase project: `nvvxlucrilnclxswbpht`

This register records database dependencies found by catalog inspection. A zero row count does not prove an object is unused.

## 1. Current row counts

| Object | Rows | Assessment |
|---|---:|---|
| `hr.org_structure_data` | 60 | Active source of truth for the six Excel dimensions |
| `hr.org_structure_staffing_norms` | 132 | Active company-scoped norms |
| `hr.staffing_positions` | 0 | Legacy staffing-position table; still referenced by triggers/functions/FKs |
| `core.organizational_units` | 0 | Legacy HR hierarchy table, but also part of CORE permission-scope logic |
| `hr.org_structure_options` | 0 | Legacy imported option table; still referenced by FK/RPC history |
| `hr.org_structure_import_batches` | 0 | Legacy import-batch table; referenced by old tables |
| `hr.positions` | 0 | Legacy position catalog; still referenced by FK, list fallback and validation |
 
## 2. Verified foreign-key dependencies

### `hr.employments`

- `employments_staffing_position_fk` → `hr.staffing_positions(tenant_id,id)`
- `employments_org_structure_option_id_fkey` → `hr.org_structure_options(id)`
- `employments_unit_fk` → `core.organizational_units(tenant_id,id)`
- `employments_position_fk` → `hr.positions(tenant_id,id)`
- `employments_position_ref_fk` → `hr.positions(tenant_id,id)` (duplicate-looking FK; do not drop before checking constraint history and intended uniqueness)
 
### Other legacy relationships

- `hr.staffing_position_events` → `hr.staffing_positions`
- `hr.staffing_positions` → `core.organizational_units`, `hr.positions`, `hr.org_structure_import_batches`, `core.companies`, `core.tenants`
- `hr.org_structure_options` → `core.organizational_units`, `hr.positions`, `hr.org_structure_import_batches`, `core.companies`, `core.tenants`
- `hr.org_structure_import_batches` → `core.companies`, `core.tenants`, `auth.users`

These constraints are active database dependencies regardless of current row counts.

## 3. Verified triggers

| Trigger | Table | What it currently protects |
|---|---|---|
| `employments_staffing_capacity_guard` | `hr.employments` | Calls `hr.validate_staffing_position_capacity()` before insert or update of `staffing_position_id`, `staffing_fraction`, or `status` |
| `staffing_positions_capacity_guard` | `hr.staffing_positions` | Prevents lowering an old staffing-position norm below its occupied units and blocks incompatible changes |
| `trg_validate_employment_scope` | `hr.employments` | Validates legacy `organizational_unit_id` and `position_id` against CORE units and `hr.positions` |
| `trg_sync_org_staffing_norm_on_value_rename` | `hr.org_structure_data` | Synchronizes/merges the new model's norm values when an imported org value is renamed |

### Critical finding: capacity gap in the new model

The current capacity trigger on `hr.employments` is driven by `staffing_position_id` and calls the legacy `hr.staffing_positions` model. The new norm table `hr.org_structure_staffing_norms` is not part of that trigger path.

The new summary RPC calculates actual FTE by company and each of the six text dimensions, but this is a reporting calculation, not a transactional capacity guard. Therefore the current database inspection does **not** prove that the new model prevents exceeding approved FTE, especially during simultaneous hiring/updates.

Do not claim capacity protection for the new model until a transaction-safe guard is designed and tested.

## 4. Verified function dependencies

- `hr.validate_staffing_position_capacity()` reads `hr.staffing_positions` and `hr.employments`; it serializes capacity checks with an advisory transaction lock keyed by staffing-position ID.
- `hr.staffing_occupied_units(...)` calculates occupancy against the old staffing-position ID.
- `public.nexus_hr_create_employee_onboarding(...)` contains the old `p_staffing_position_id` flow and validates company, position, department and staffing capacity against `hr.staffing_positions`.
- `public.nexus_hr_update_employment(...)` still accepts and validates legacy `staffing_position_id`, `organizational_unit_id` and `position_id` fields.
- `hr.validate_employment_scope()` reads `core.organizational_units` and `hr.positions`.
- `public.nexus_hr_list_employees(...)` reads the legacy organizational-unit name and uses `hr.positions` as a fallback when `employments.org_position` is empty.
- `core.has_permission(...)` and `hr.actor_has_permission(...)` validate organizational-unit scope through `core.organizational_units`.
- `public.nexus_manage_org_unit(...)` provides CRUD operations on `core.organizational_units`.

## 5. Important distinction: CORE permission scope vs HR org structure

`core.organizational_units` must not be treated as merely an obsolete HR screen table. It is referenced by CORE permission evaluation for the `organizational_unit` scope. Even if the old HR hierarchy is retired, the authorization model must first be redesigned or explicitly preserve this scope entity.

## 6. Active new-model path

- Edge Function: `org-structure-import` (deployed version 9; source synchronized in GitHub).
- RPCs: `nexus_hr_import_org_structure_data`, `nexus_hr_list_org_structure_data`, `nexus_hr_manage_org_structure_value`, `nexus_hr_get_org_staffing_summary`, `nexus_hr_set_org_staffing_norm`.
- Employment update path: `nexus_hr_update_employment_with_references` and `nexus_hr_update_employment_reference_fields`.
- The name `nexus_hr_manage_org_structure_value` is historical but its live definition operates on `hr.org_structure_data`; it is active and must not be removed as a legacy RPC.

## 7. Cleanup sequence — not yet authorized or performed

1. Replace or retire the old onboarding path that requires `staffing_position_id`.
2. Design and test a transactional capacity guard for `hr.org_structure_staffing_norms` (including concurrent transactions).
3. Remove the employee-list fallback to `hr.positions` only after all existing employment data and UI are migrated.
4. Replace the legacy `validate_employment_scope` trigger behavior without weakening tenant/company scope validation.
5. Separate CORE organizational-unit permission scopes from HR's retired organizational hierarchy, if the product still needs that scope.
6. Verify all RPC, Edge Function, frontend, FK, trigger, view, scheduled-job and historical-data dependencies.
7. Only then propose exact DROP statements in a separate reviewed migration.

No tables, functions, columns, triggers, constraints or business data were deleted or modified during this audit.
