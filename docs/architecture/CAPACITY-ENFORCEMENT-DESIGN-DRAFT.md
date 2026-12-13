# Draft: transaction-safe capacity enforcement for the new staffing model

Status: **design proposal — not approved and not implemented**  
Date: 2026-12-14

## 1. Current problem

The active capacity trigger protects the legacy `hr.staffing_positions` model through `employments.staffing_position_id`. New org-structure norms live in `hr.org_structure_staffing_norms` and are currently used for summary display only.

The new model can therefore display a negative difference but does not yet prevent an over-capacity hire or transfer.

## 2. Capacity model proposed

Keep the existing six-dimensional design. For each employment, check each populated dimension independently:

- department
- position
- region
- city
- department code
- project

The capacity bucket key is:

`tenant_id + company_id + dimension + value`

For a proposed employment change, calculate the resulting FTE in every affected bucket. A change is valid only when every applicable bucket remains within its approved units.

This preserves the user's existing rule that each of the six tabs has its own approved norm and actual FTE column. It does not invent a seventh combined catalog or a per-seat entity.

## 3. Transaction algorithm

The validator must run inside the same database transaction as the employment write:

1. Load and lock the employment being changed, if any.
2. Resolve old and proposed company plus all six old/new dimension values.
3. Build the distinct affected capacity-bucket keys.
4. Acquire transaction-scoped locks for those keys in a deterministic sorted order. This prevents two concurrent hires from both reading the same free capacity and exceeding it.
5. Read approved norms for the proposed buckets.
6. Calculate actual FTE at the relevant effective date, excluding the employment being changed and then including its proposed state.
7. Reject the entire transaction if any applicable bucket would exceed its approved units.
8. Save employment fields and history only after every capacity check passes.

The norm-setting operation must use the same bucket lock before lowering a norm, otherwise a norm can be reduced concurrently with a hire.

## 4. Operation coverage

The same validator must be called from all paths that can affect staffing occupancy:

- candidate-to-employee conversion / initial employment creation;
- direct employee onboarding;
- employment updates changing company, status, dates, FTE or any of the six org dimensions;
- transfer between companies or org values;
- termination or end-date changes;
- norm reductions.

The guard must not depend on the legacy `staffing_position_id` field.

## 5. Date semantics

The current implementation rejects future-dated employment changes but allows a future `start_date`. The design must distinguish:

- current occupancy (what is counted today);
- planned occupancy on a future employment start date.

A future start must not consume today's actual FTE, but it should be checked against capacity on its planned start date if the system intends to reserve capacity in advance.

Future-dated transfers and terminations are not yet supported as scheduled changes. Do not silently claim they are.

## 6. Tests required before release

- A hire that stays within all configured norms succeeds.
- A hire that exceeds any one configured dimension fails and leaves no partial employee/employment/event/candidate-link changes.
- A transfer checks destination buckets and releases source buckets atomically.
- A termination releases occupancy according to the effective-date rule.
- Reducing a norm below existing occupancy is rejected.
- Two concurrent hires competing for the last available fraction cannot both succeed.
- Two simultaneous transfers do not deadlock; lock acquisition order is deterministic.
- Missing norms follow the explicitly approved business rule below.
- Company A values/norms never affect Company B.

## 7. Business rule requiring owner decision

**What should happen when an employment has a value in one of the six dimensions but no approved norm exists for that value in the selected company?**

Possible policies:

- **Strict:** block hire/update until a norm is set for every populated dimension.
- **Permissive:** treat a missing norm as “not capacity-controlled”; enforce only dimensions that have a norm.

No policy is implemented or assumed by this document. The owner must decide before coding the validator.
