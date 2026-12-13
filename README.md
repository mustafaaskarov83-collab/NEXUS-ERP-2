# NEXUS ERP 2.0

Internal ERP foundation for a group of companies. The repository contains the browser application and the tracked Supabase Edge Function and migration sources.

## Current implementation

The project currently includes:

- CORE: group/company context, user accounts, memberships and role/permission workflows.
- HR: employees, employments, employee cards and employment history.
- Recruitment: candidate portal and candidate-to-employee conversion.
- Military registration: employee military profile, checks and private document handling.
- Org structure: one Excel dataset with six columns and six corresponding employee-card selections.
- Staffing norms: company-scoped planned FTE values and actual active FTE summaries.

These areas are implemented to varying degrees. The end-to-end business workflows and security controls are still under verification; the presence of a screen or endpoint is not a sign-off that the workflow is production-ready.

## Official org structure and staffing model

The official model is documented in:

- [Official org structure and staffing model v1](docs/architecture/ORG-STRUCTURE-AND-STAFFING-MODEL-v1.md)
- [Legacy dependency register](docs/architecture/LEGACY-DEPENDENCIES.md)
- [HR core workflow audit](docs/audits/HR-CORE-WORKFLOW-AUDIT.md)
- [Draft capacity-enforcement design](docs/architecture/CAPACITY-ENFORCEMENT-DESIGN-DRAFT.md)

Short version:

- `hr.org_structure_data` is the single source of truth for the six Excel dimensions: department, position, region, city, department code and project.
- `hr.org_structure_staffing_norms` stores approved values by company, dimension and value.
- `hr.employments` stores the employee's actual company employment, FTE fraction and six selected org-structure values.
- Actual FTE is calculated from active employments and active employees, using employment dates.
- The current model aggregates norms by each dimension. It does **not** yet create a uniquely identified individual staffing seat linked by FK to an employment.

Legacy organizational-unit and staffing-position objects remain in the database pending dependency analysis. They are not the source of truth for new org-structure and staffing-norm screens. Do not delete them until the dependency audit is complete.

## Repository and database status

The current Supabase migration history contains 80 applied records. The repository contains 25 SQL migration files: 23 match applied migration names, while 57 applied migration names have no matching SQL source file. Two repository migration files have no matching applied record.

All 14 currently deployed Edge Function entrypoints now have matching `index.ts` files in this repository; the sources were compared byte-for-byte against deployed code on 2026-12-14.

The migration history and remaining recovery work are tracked in [Migration reconciliation](docs/database/MIGRATION-RECONCILIATION.md). The current table inventory is in [Schema inventory](docs/database/SCHEMA-INVENTORY.md). A machine-readable [live table metadata snapshot](docs/database/SCHEMA-METADATA-SNAPSHOT.json) and [database objects snapshot](docs/database/SCHEMA-OBJECTS-SNAPSHOT.json) are also committed. These snapshots improve auditability but do not replace a native schema-only SQL dump. Deployed Edge Function versions and JWT settings are tracked in [Edge Function manifest](docs/deployment/EDGE-FUNCTIONS.md).

**The project is not yet proven reproducible from GitHub alone.** A complete schema-only SQL dump and clean-install verification are still outstanding. Do not claim that a fresh environment can be rebuilt from the repository until those checks pass.

## Development rules

1. Do not add large modules while architecture, source reconciliation and HR core workflows are under audit.
2. Every schema change starts as a reviewed SQL migration committed to GitHub.
3. Only then apply that exact migration to Supabase.
4. Never edit production schema outside the migration process.
5. Do not delete legacy tables, columns, functions, constraints or history until all dependencies and data-retention requirements are verified.
6. Report separately what was verified by source/database inspection and what still requires a real browser or end-to-end test.

## Supabase setup

1. Open the Supabase project `nvvxlucrilnclxswbpht`.
2. Go to Project Settings → API.
3. Use the project's publishable key (or legacy anon key if the project still uses it) in `config.js`.
4. Never put the `service_role` key or any secret key in browser code.

Protected application data is accessed through authorized server-side operations. Never add direct browser access to protected tables as a shortcut around the authorization model.
