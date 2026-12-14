# NEXUS ERP 2.0 — New-model staffing capacity enforcement

Status: **database guard implemented; core database tests passed; company isolation and browser warning display remain unverified**  
Decision date: 2026-12-14

## 1. Approved business rule

The six Excel-backed dimensions are independently controlled per tenant and company:

- department
- position
- region
- city
- department code
- project

For each populated dimension:

- A configured norm is enforced.
- An explicit norm of zero blocks any positive occupancy.
- If no norm row exists, the change is permitted (permissive policy).
- Current occupancy is measured as FTE for active employments of active employees whose employment dates include today.
- Future start dates do not reserve today's capacity.

The six dimensions remain independent buckets. This does not create a separate per-seat entity or a seventh combined catalog.

## 2. Implemented database protection

Migration: `20261214010000_enforce_org_staffing_capacity.sql`

The migration adds database triggers for:

- inserts and updates to employment company, status, dates, FTE and all six new org fields;
- reactivation of an employee, which can make existing employments count again;
- inserts and changes to staffing norms, preventing a norm from being lowered below current occupied FTE.

The existing legacy trigger based on `staffing_position_id` remains in place. The new guard does not replace or delete legacy objects.

Both employment changes and norm changes acquire transaction-scoped advisory locks using the same tenant/company/dimension/value key. Locks are acquired in deterministic order for the affected source and destination buckets.

## 3. Important boundaries

- Missing norms permit the operation at the database level. The HR employment-save flow calls a service-role-only RPC after a successful save and returns a structured warning for each selected dimension without a company-scoped norm. The employee card displays that warning after refresh. Browser-level display of this warning has not yet been confirmed.
- Future start dates do not reserve future capacity.
- Scheduled future transfers and terminations are not implemented.
- This protects the six current independent dimensions. It does not model a unique staffing-seat record assigned to one or more employees.

## 4. Verification completed

- Migration was saved in GitHub before it was applied to Supabase.
- Database confirms all three new trigger paths are installed.
- A zero norm blocks a positive assignment.
- A norm cannot be lowered below current occupied FTE.
- All six dimensions were independently tested: assignment into a zero-norm bucket was rejected for each one.
- Parallel transactions competing for a 1.00 FTE department norm were tested: the first assignment succeeded; the concurrent second assignment was rejected because projected occupancy would be 2.00 FTE.
- Transfer from a source bucket into a destination bucket with zero norm was rejected; the same transfer was allowed after the destination norm was raised to 1.00 FTE.
- Employee reactivation that would exceed the department norm was rejected.
- The missing-norm warning RPC returned the expected warning in a rollback transaction.
- Temporary test changes were restored. The final checks confirmed the tested employee's active status and original department, and restored target norm/occupancy. No test data was retained.

## 5. Known unverified cases and limits

- **Company isolation was not tested.** The current database contains only one company in this tenant (`nexus`). There is no second company against which to verify that identical dimension values and staffing norms remain isolated. No second company was created just for testing.
- Concurrent norm reduction versus employment creation has not had a separate dedicated race test. The two paths use the same advisory-lock key, but this specific race remains unverified.
- Browser-level confirmation of the missing-norm warning and browser-level display of a capacity rejection remain pending.
- Future start dates do not reserve capacity; future-dated transfers/terminations are not implemented.

Do not describe the unverified cases above as passed. The current evidence supports the implemented database guards and the specific tests listed in section 4, not complete acceptance of every multi-company or browser workflow.
