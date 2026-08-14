# Implementation Notes

## 1. What I changed

**Task 1 — the two seeded bugs, fixed at the root**

- `computeDiff` compared only `unitPrice`, so a line whose quantity or description changed was reported
  as `unchanged`. It now compares **quantity, unit price and description** (see §5 for why description is
  in that list).
- `canApprove` returned true for any `PENDING_APPROVAL` CR regardless of who was looking at it. It now
  requires **both** the status *and* `canApprovePolicy(user)`. `canReject` had the same defect; I fixed it
  at the same time even though no provided test covered it.

**Task 2 — list**

- Implemented `visibleRows` so the rendered table narrows by the selected status (`ALL` shows everything).
- Added a **filtered-empty** state. Previously, filtering to a status with no matches rendered a headed
  table with an empty body and no explanation. The table is now gated on there being visible rows, and a
  distinct `.cr-list__no-match` message names the active filter.
- The Delta column rendered a bare `500`. It now renders signed money (`+USD 500.00`) using each summary's
  own `currency`, so the same field reads the same way on both screens.
- The list takes a `selectedId` input and marks the row the detail pane is showing. Without it, once list →
  detail navigation worked there was nothing to say which record you were looking at.

**Task 3 — detail**

- **Timeline** ordered oldest-first, sorting a *copy* of the audit array (§3).
- **Signed delta**: an increase renders as `+USD 500.00`. The sign rule lives in `formatDelta` alongside
  `formatMoney` in `common/money.util.ts`, because the list needs the same rule — I extracted it when the
  second caller appeared, not before.
- **Approve / Reject** implemented through a single `runAction` helper that owns the in-flight and failure
  behaviour (§3).
- **Reject reason validation**: `Validators.required` plus a `notBlank` validator.

**Task 4 — permissions and UX states**

- Action availability depends on **both** the CR's status and the user's policy, in one place each
  (`canApprove` / `canReject`), and is re-checked at the call site (§3).
- Every `ViewState` branch is rendered in both templates — loading, loaded, empty, error — plus the
  filtered-empty case the scaffold left blank. A read-only user sees the whole record and no usable action.

**Task 5 — tests**

The provided suite had 7 tests (5 passing, 2 failing on purpose). It now has **46, all passing**. Most of
the added ones assert on rendered DOM rather than on class methods.

**Three defects I found by clicking through the running app**

The first two were not caught by the provided tests or by mine, because both only ever rendered one CR
into a fresh component. They only appear once you use the app as a reviewer would.

- **Selecting a different CR did nothing.** The shell reuses one detail pane and rebinds `[id]`, so the
  component instance is not recreated and `ngOnInit` runs exactly once. Clicking a second row updated the
  input and nothing else — the pane kept showing the first CR. Fixed with `ngOnChanges`, which reloads on
  every change to `id` after the first. A rejection reason typed against the previous CR is cleared at the
  same time, because it belonged to that decision, not this one.
- **A slow response could overwrite the CR you had moved on to.** `load()` and the action helper both
  wrote their result into `state` unconditionally on resolve, so a late response for a CR you had
  navigated away from would replace the one on screen. Both now capture the id they were issued for and
  discard the result if the pane has since moved — the same class of problem as the double-click, one step
  further out.
- **The list went stale after a decision.** Covered under §5.

**Styling — `src/styles.css` only**

The scaffold notes that visual polish is not part of the exercise, and I agree, so I want to be clear
about what this is and is not. It is a **rewrite of `src/styles.css` and nothing else**: no template
changed, no class was renamed, no dependency was added, and no markup moved. Behaviour therefore cannot
have shifted — the suite passed untouched against the same DOM.

I did it for two reasons. The scaffold rendered timeline entries as one run-on string
(`CREATEalice2026-03-02T09:00:00.000Z`) because the spans had no separation, and it set a text colour but
no background, so on a machine with a dark OS theme the whole app rendered as dark-on-dark and was
unreadable. Both are visible in a walkthrough recording.

The choices worth naming, since they are choices:

- **Figures are tabular and right-aligned**, and identifiers and timestamps are monospaced. This screen is
  a ledger; money should line up in a column and `CR-1` / `SKU-A` are codes rather than prose.
- **Status colour encodes decision state, not decoration.** `PENDING_APPROVAL` is amber because it is the
  only status that asks the approver to do something; approved/applied are green, rejected/cancelled red,
  draft/submitted neutral. The diff kinds reuse the same three semantics, plus a left border on the row —
  a redline, the way an amended contract is marked up.
- **The delta is the largest thing on the detail pane.** It is the number the whole screen exists to
  justify.
- **The audit trail is drawn as a rail with dots** rather than the browser's default numbering. Ordering
  carries real information here, so it is worth drawing; the newest entry's dot is accented.
- **The app title is deliberately small.** The approver is here for the change request, not the product
  name.
- Dark mode via `prefers-color-scheme` (including `color-scheme`, so native controls theme correctly),
  a stacked layout under 860px, visible `:focus-visible` rings, and transitions behind
  `prefers-reduced-motion`.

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
note in §3).

## 3. Invariants I keep

| Invariant | How / where |
|---|---|
| **The UI never offers an action the user may not take.** | `canApprove` / `canReject` require the CR to be `PENDING_APPROVAL` **and** `canApprovePolicy(user)`. The template binds both to `[disabled]` and `*ngIf`. |
| **No invalid action ever reaches the API.** | `approve()` / `reject()` re-check `canApprove` / `canReject` at the call site and return early. The template's `[disabled]` is the affordance; the guard in the handler is the control. Pinned by two tests that call the methods directly, as if the disabled button were bypassed. |
| **No duplicate action.** | `submitting` is set before the call and cleared in `finally`; both handlers return early while it is true. Two `approve()` calls on a 50 ms network produce **one** API call and **one** `APPROVE` audit entry. |
| **A failed action never rewrites the CR.** | `runAction` replaces `state` only on success. On failure it sets `actionError` and leaves `state` untouched, so the status still reads `PENDING_APPROVAL` and the buttons become usable again for a retry. |
| **The view never guesses the server's state.** | On success the component stores the `CrDetail` the API returned rather than patching the status locally, so the rendered status and audit trail are the server's. |
| **A stale response never lands.** | `load()` and `runAction` capture the CR id they were issued for and discard the result if `this.id` has changed since. Selecting another CR mid-request cannot leave you looking at the wrong record. |
| **The two panes agree.** | A successful decision emits `actioned`; the shell reloads the list, so a row's status never contradicts the detail pane beside it. |
| **The audit trail is never reordered.** | `getChangeRequest` returns `{ ...cr }` — a shallow copy — so `audit` is still the array the service holds. `timeline` sorts a copy: `[...audit].sort(...)`. Sorting in place would permanently reorder the stored trail. A test asserts the source array is still newest-first after rendering. |
| **A rejection always carries a real reason.** | `Validators.required` + `notBlank`; the value is trimmed before it is sent. |
| **No blank screens.** | Every `ViewState` status has a rendered branch in both templates, and filtered-empty has its own message distinct from an empty org. |

## 4. Testing strategy

- **DOM-level where the behaviour is a rendered one.** Disabled buttons are asserted via
  `HTMLButtonElement.disabled`, the diff via the `data-kind` attribute the template stamps on each row,
  the timeline via the rendered order of `.cr-timeline__action`, the filter by dispatching a real `change`
  event on the `<select>`, and the rejection reason by dispatching `input` on the textarea so the reactive
  control picks it up the way it would from a user.
- **Pure tests where the logic is pure.** `computeDiff` keeps its unit tests; the DOM test for the diff
  panel is a counterpart, not a replacement.
- **Unhappy paths are driven through the mock, not through real delays** — `failNext` for failures,
  `latencyMs = 50` for the in-flight assertions. To assert mid-flight state I call the action *without*
  awaiting it, run change detection, assert, then await.
- **A host component where the wiring is the thing under test.** The `id`-change tests bind `[id]` through
  a real template, because that is what makes Angular call `ngOnChanges` — assigning `componentInstance.id`
  directly produces no change record and would have passed against the broken code.
- **I checked that the important tests actually fail.** For the three guards that carry the most weight —
  the duplicate-action guard, the `ngOnChanges` reload and the stale-response check — I removed each one
  and confirmed the matching test went red before restoring it. A test that cannot fail is not coverage.
- **Deliberately skipped, given the budget:** a test for the retry button on the error state, and tests for
  the demo shell in `src/app/`. The shell now carries one behaviour (forwarding `actioned` to reload the
  list), so that gap is real rather than trivial; the component-side contract — that a successful decision
  emits and a failed one does not — is tested, and only the forwarding is not.

## 5. Assumptions and judgment calls

- **`description` is part of the diff comparison.** Fixture CR-2 ("Replace SKU-B supplier") has identical
  quantity, unit price and `delta: 0` — only the description changes. Comparing prices alone would report
  a supplier substitution as `unchanged`, which is exactly the amendment an approver most needs to see. A
  change with no financial delta is still a change that needs review.
- **`canReject` reuses `canApprovePolicy`.** The policy convention defines `r` / `a` / `x` and no dedicated
  reject action, and rejecting exercises the same approval authority over the same CR. If the real contract
  adds a reject policy, this is a one-line change in one getter.
- **Approve stays rendered-but-disabled while the Reject block is removed entirely.** This is
  intentionally inconsistent, and it is inherited: the provided spec asserts
  `querySelector('.cr-actions__approve').disabled`, which requires the button to still be in the DOM,
  while the scaffold's Reject block is wrapped in `*ngIf="canReject"`. I kept both behaviours rather than
  break a provided test. My own preference would be one rule for both — keep both controls visible and
  disabled, so a read-only user can see that the actions exist and that they are not theirs, rather than
  wondering whether the page failed to load.
- **Filtered-empty is a distinct state from an empty org.** `state.status === 'empty'` means the
  organization genuinely has no change requests; `.cr-list__no-match` means the active filter excluded them
  all. They need different messages because they need different responses from the user.
- **`delta` is trusted from the API, not recomputed as `newTotal - baselineTotal`.** The fixtures agree
  either way. `delta` is a server field carried on both `CrSummary` and `CrDetail`, and the list screen has
  no line items or totals from which to derive it — recomputing it on the detail screen only would create a
  second source of truth for the same number, on one of the two screens. Money arithmetic belongs on the
  server. If the two ever disagreed, I would want that surfaced as a server bug rather than silently
  papered over by the client.
- **Whitespace-only rejection reasons are rejected.** `Validators.required` treats `'   '` as present, but
  the reason ends up on a permanent audit entry that someone reads later to understand why spend was
  refused. The value is also trimmed before it is sent.
- **The list refreshes after a decision, via an event rather than a shared store.** The two panes are
  siblings that each load their own data, so approving on the detail screen left the list row reading
  `PENDING_APPROVAL` beside a detail pane reading `REJECTED`. The detail component now emits `actioned`
  with the server's CR on success, and the shell — which owns both panes — reloads the list. I chose an
  output over giving the detail pane a reference to the list, or introducing a store, because the brief
  rules out state-management libraries and one event is the smallest thing that makes the two views agree.
  At more than two screens I would lift the CR into a small shared service instead.
- **Six scaffold files ship failing `prettier --check`** (both templates, `cr-list.component.ts`,
  `cr-api.service.ts`, `fixtures.ts`, `index.html`). I left them alone and kept only my own added lines
  formatted, so the diff stays reviewable — running `npm run format` across the tree would have buried the
  real changes in unrelated reflows.

## 6. Tradeoffs

The three I would defend, each of which cost something:

- **Two guards on the same action instead of one.** The template's `[disabled]` and the early return in
  `approve()` overlap, which is duplication. I kept both because they do different jobs: the attribute is
  the affordance and the early return is the control, and the control has to sit where the call is made.
  The cost is that a reader has to understand why the same condition appears twice; the comment says so.
- **An output event instead of a shared store**, to keep the list and detail panes in agreement. A store
  would scale better and would not need the shell to mediate. The event is smaller, adds no dependency and
  no new concept, and stays inside the architecture the scaffold set. At a third screen this is the wrong
  call and I would switch.
- **Trusting the server's `delta` rather than deriving it from the totals.** Deriving would make the detail
  screen internally consistent by construction. Trusting keeps one source of truth for a money figure that
  also appears on the list, where nothing is available to derive it from. I would rather a server/client
  disagreement show up as a visible bug than be silently hidden by a client-side recomputation.

## 7. Where I used AI

I used Claude Code throughout, and I can explain and modify every line in this repo.

- **Orientation.** Angular is new to me — I am a backend engineer (NestJS / Kafka / Prisma). I used it to
  walk the scaffold file by file and translate Angular concepts into terms I already know (a component's
  getters as computed properties re-read per change-detection pass, `TestBed` as a DI container for tests,
  `ViewState<T>` as a discriminated union over a request lifecycle).
- **Implementation and tests.** Drafting the component code and the specs, then iterating on them. Every
  behavioural decision in §5 is mine; the diff-comparison call in particular came out of reading fixture
  CR-2 and noticing the `delta: 0` supplier swap.
- **Review.** Two things it caught that I would have missed as an Angular newcomer: that
  `getChangeRequest` returns a shallow copy, so sorting `audit` mutates the service's own array; and that
  the provided spec's `querySelector(...).disabled` assertion constrains Approve to stay in the DOM.
- **What I did not delegate.** The scoping, the invariants in §3, and the verification that the
  double-click test genuinely fails without its guard.

## 8. Notes on the real service contract

I did not build a backend — the brief rules it out, twice. But building against the mock surfaced things I
would want from the real service, and the UI is written on the assumption that they exist:

- **Server-side status guard.** The mock's `transition()` has none: it will approve an already-`APPROVED`
  CR and append a second `APPROVE` entry. A real service should answer **409 Conflict** for any transition
  out of a non-`PENDING_APPROVAL` state. My `submitting` guard is defence-in-depth for one browser tab; it
  is not, and cannot be, the control.
- **Idempotency on approve/reject.** A retry on a flaky network must not produce two audit entries. An
  idempotency key on the mutation, or a conditional update keyed on the current status, gives the client a
  safe retry.
- **Optimistic concurrency for concurrent approvers.** Two reviewers with the CR open should not both win.
  A version or `ETag` with `If-Match` makes the second one lose cleanly with a 412 and re-read.
- **Policy enforced server-side.** The UI must never *offer* an action the user cannot take, but the API is
  what *stops* them. The mock already gets this right for org scoping — a cross-org read answers
  `Not found`, which the detail page renders as its error state — while leaving policy to the client.
- **Append-only audit.** Entries should only ever be added, never reordered or edited. That is the same
  reason the UI sorts a copy rather than the array it was handed.

## 9. What I'd improve with more time

1. **Accessibility pass.** The states already use `role="status"` / `role="alert"`, but the rows are
   clickable `<tr>`s with no keyboard affordance, and the diff table has no caption or scope attributes.
   I left this rather than half-do it: `tabindex` on a `<tr>` without the right semantics is worse than an
   honest note, and doing it properly means reworking the row markup, which the brief asks me to preserve.
2. **Optimistic concurrency in the client**, once the server exposes a version: send `If-Match`, and on a
   412 show "someone else acted on this" and re-read rather than overwriting.
3. **A test for the error-state retry button**, and a small harness for driving the demo shell's user
   switcher, so the permission matrix is covered end-to-end rather than per component. The shell now
   carries a little behaviour of its own (it forwards `actioned` to the list), so it is no longer purely
   glue.
4. **One quirk in the provided mock, left deliberately untouched.** `failNext` is only consumed by the
   `settle()` path, so a call that fails through `fail()` — a cross-org read, say — leaves `failNext` armed
   and poisons the *next* call. I did not fix it because the mock is the fixed contract my components are
   written against; changing it would move the baseline the exercise is graded on.
