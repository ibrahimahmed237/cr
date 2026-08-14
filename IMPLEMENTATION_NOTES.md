# Implementation Notes

> Fill this in as part of your submission. 1–2 pages, bullet points are fine. Delete these
> instructions before submitting.

## 1. What I changed
<!-- Grouped by task: bugs fixed and features implemented (component + template). -->

-

## 2. Component & state model

There are two screens. **`CrListComponent`** loads the CRs visible to the current user (the mock API is
org-scoped, so the org filter is applied server-side) and renders one row per CR with an in-page status
filter. **`CrDetailComponent`** takes the selected CR id as an `@Input`, loads the full CR, and renders
three read-only panels — the baseline-vs-proposed line-item diff, the totals with a signed delta, and the
approval timeline — plus the Approve/Reject actions.

Each component owns exactly one piece of async state: a `ViewState<T>` of
`{ status: 'idle' | 'loading' | 'loaded' | 'empty' | 'error', data, error? }`. The template branches on
`state.status`, so every state — including the unhappy ones — has an explicit rendered representation and
there is no boolean-flag soup to keep in sync. The detail component adds two narrow fields alongside it:
`submitting`, which is true only while an approve/reject call is in flight, and `actionError`, which holds
a failed action's message without disturbing the loaded CR.

Everything else the templates render is a **getter** derived from that state — `visibleRows`, `diff`,
`timeline`, `deltaLabel`, `canApprove`, `canReject`. Angular re-reads getters on each change-detection
pass, so derived values can never drift out of sync with their source the way a cached field would. The
getters are kept pure and cheap: no side effects, no mutation of the underlying data (see the timeline
note in §5).

## 3. Invariants I keep
<!-- Which properties the UI guarantees, and where in the component/template each is enforced. -->

| Invariant | How / where |
|---|---|

## 4. Testing strategy
<!-- What you tested (component/DOM vs pure) and why; what you deliberately skipped given the budget. -->

-

## 5. Assumptions
<!-- Where the requirements left room for interpretation, the calls you made and why. -->

-

## 6. Where I used AI
-

## 7. What I'd improve with more time
-
