# HR core workflow audit — candidate to employment and staffing norms

Audit date: 2026-12-14  
Supabase project: `nvvxlucrilnclxswbpht`  
Scope: read-only database and source inspection. No business records or schema were changed.

## 1. Live data snapshot

| Check | Result |
|---|---:|
| Candidate applications with status approved | 2 |
| Approved applications already linked to an employee | 1 |
| Converted applications with a linked employment | 1 |
| Active employments of active employees | 3 |
| Active FTE total | 3.00 |
| Employment history events | 11 |
| Employment history events with a reason | 11 |

For the one converted candidate, the database currently has one linked employment. Its new org position and department fields are populated, and its position value has a company-scoped norm. It has one `hired` event and two `data_corrected` events; all three have reasons and effective dates.

These are current-state observations. They do not prove that a clean candidate-to-employment workflow succeeds from the UI in one uninterrupted transaction.

## 2. Confirmed architecture path

- Frontend calls Edge Function `hr-create-employee`.
- When `candidate_application_id` is present, the Edge Function calls `nexus_hr_create_employee_from_candidate` and passes the submitted body as `p_payload`.
- The candidate conversion RPC locks the application row, requires status `approved`, rejects an already linked application, calls `nexus_hr_create_employee_onboarding`, optionally transfers military registration data, then stores `linked_employee_id`, `converted_at` and `converted_by_user_id`.
- The onboarding wrapper still validates legacy fields `organizational_unit_id`, `position_id` and `staffing_position_id` against `hr.staffing_positions` when a legacy staffing position is supplied.
- The regular non-candidate branch in `hr-create-employee` currently passes null for all three legacy organizational/staffing IDs and sets `staffing_fraction = 1`.

## 3. Confirmed capacity-control gap

The live `employments_staffing_capacity_guard` trigger still calls the legacy capacity validator keyed by `staffing_position_id`.

The new `hr.org_structure_staffing_norms` table is not included in that trigger path. The new summary RPC computes actual FTE and compares it with approved norms for display, but it does not block writes. The new org-reference update RPC validates that selected text values exist in `hr.org_structure_data`; it does not check available capacity.

Therefore:

- The current database can display an over-norm difference.
- The current new-model write path is not proven to reject an over-capacity hire or transfer.
- No concurrent transaction test has been run against the new norms.
- The old trigger does not protect the new norm model when `staffing_position_id` is null.

Do not claim that the new model has capacity enforcement.

## 4. What is green and what is not

| Requirement | Status | Evidence / remaining work |
|---|---|---|
| Candidate approval is required | Database guard present | Conversion RPC checks `status = 'approved'` |
| Duplicate conversion is blocked | Database guard present | Locks candidate row and rejects non-null `linked_employee_id` |
| Candidate-to-employee link is stored | Present in live data | One converted application currently linked |
| Employment is created | Present in live data | One employment joins to converted employee |
| Military fields are transferred | Code path present | Requires role-specific runtime test |
| New six org fields are populated | Present for converted employment | Must test fresh conversion in browser |
| Staffing norm value exists | Present for converted position | This is value matching, not a foreign-key assignment to a staffing seat |
| Capacity enforcement for new norms | **Not implemented / not verified** | New norm table is outside the legacy trigger path |
| Effective date and reason in history | Present in live data | 11/11 current events have reason; UI end-to-end still needs test |
| Full browser end-to-end flow | **Not yet verified** | Requires controlled test with a dedicated test candidate and explicit approval |

## 5. Important model distinction

The current design stores approved staffing units by company, dimension and text value. It does not create a uniquely identified staffing seat and does not store a foreign key from an employment to one specific seat.

The phrase “employee linked to staffing norm” currently means that one or more of the employment's six text values match values that have company-scoped norms. It does not mean that the employment owns a reserved slot.

Before implementing capacity enforcement, the business rule must be explicit:
- Should each of the six dimension norms independently constrain aggregate FTE for that value?
- What happens when a norm is absent for one of the six dimensions?
- Should a transfer check the destination values atomically and release the old values in the same transaction?
- Should the system reject the change or allow it with an authorized override and audit reason?

## 6. Next safe technical step

Design a single transaction-safe capacity validator for the new six-dimension norm model, including company scope, effective dates, FTE, concurrent changes and transfers. First produce the design and tests; do not implement until the capacity semantics above are confirmed.

No schema or application code was changed during this audit.
