# NEXUS ERP 2.0 — New-model staffing capacity enforcement

Status: **database guard implemented; UI warning and concurrency stress test remain**  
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

- Missing norms permit the operation at the database level. The HR employment-save flow now calls a service-role-only RPC after a successful save and returns a structured warning for each selected dimension without a company-scoped norm. The employee card displays that warning after refresh. The Org Structure page also labels rows with no norm as uncontrolled.
- Future start dates do not reserve future capacity.
- Scheduled future transfers and terminations are not implemented.
- This protects the six current independent dimensions. It does not model a unique staffing-seat record assigned to one or more employees.

## 4. Verification completed

- Migration was saved in GitHub before it was applied to Supabase.
- Database confirms all three new trigger paths are installed.
- Transactional rollback test confirmed that a zero norm blocks assignment.
- Transactional rollback test confirmed that a norm cannot be lowered below current occupancy.
- After tests, live counts remained unchanged: 3 employees, 3 employments, 132 norms, 11 employment events.
- No test data was retained.

## 5. Remaining acceptance tests

- Missing norm: warning RPC was tested in a rollback transaction; it returned the expected department warning. The employee-card Edge Function is deployed with this RPC integration. Browser-level confirmation of the displayed warning is still pending.
- All six dimensions were independently tested: assignment into a zero-norm bucket was rejected for each one. Test writes were rolled back.
- Parallel transactions competing for a 1.00 FTE department norm were tested: the first assignment succeeded; the concurrent second assignment was rejected at 2.00 FTE. Temporary test records and employment values were restored; counts returned to baseline.
- Reducing a norm below current occupancy was rejected in a rollback test.
- Transfer between source and destination buckets, concurrent norm reduction versus employment creation, employee reactivation, and company isolation still need dedicated tests.

Do not declare the feature fully accepted until the remaining tests pass.
