# Implementation Notes

## 1. What I changed

**Task 1 — the two seeded bugs, fixed at the root**

- `computeDiff` compared only `unitPrice`, so a line whose quantity or description changed was reported as `unchanged`. It now compares **quantity, unit price and description** (§4 for why description is in that list).
- `canApprove` returned true for any `PENDING_APPROVAL` CR regardless of who was looking at it. It now requires **both** the status *and* `canApprovePolicy(user)`. `canReject` had the same defect; I fixed it too, though no provided test covered it.

**Task 2 — list.** Implemented `visibleRows`. Added a **filtered-empty** state: filtering to a status with no matches previously rendered a headed table with an empty body and no explanation. The Delta column rendered a bare `500`; it now renders signed money using each summary's own currency. The list takes a `selectedId` and marks the row the detail pane is showing.

**Task 3 — detail.** Timeline ordered oldest-first, sorting a *copy* of the audit array (§3). Signed delta, with the rule in `formatDelta` beside `formatMoney` — extracted when the second caller appeared, not before. Approve/Reject implemented through one `runAction` helper that owns the in-flight and failure behaviour. Reject reason validated with `Validators.required` plus a `notBlank` validator.

**Task 4 — permissions and UX states.** Action availability depends on both the CR's status and the user's policy, in one place each, re-checked at the call site. Every `ViewState` branch is rendered in both templates, plus the filtered-empty case the scaffold left blank.

**Task 5 — tests.** The provided suite had 7 (5 passing, 2 failing on purpose). It now has **46, all passing**, most asserting on rendered DOM.

**Three defects I found by clicking through the running app.** None were reachable from the provided tests, or from mine, because those only ever render one CR into a fresh component:

- **Selecting a different CR did nothing.** The shell reuses one detail pane and rebinds `[id]`, so `ngOnInit` runs once. Fixed with `ngOnChanges`, which reloads on every change to `id` after the first, and clears a rejection reason typed against the previous CR.
- **A slow response could overwrite the CR you had moved on to.** `load()` and the action helper wrote their result unconditionally on resolve. Both now capture the id they were issued for and discard the result if the pane has since moved — the same class of problem as the double-click, one step further out.
- **The list went stale after a decision** (§4).

**Styling.** A rewrite of `src/styles.css` and nothing else — no template changed, no class renamed, no dependency added, so behaviour cannot have shifted. Two functional reasons, both visible in a recording: timeline entries rendered as one run-on string because the spans had no separation, and the scaffold set a text colour but no background, so on a dark OS theme the app was dark-on-dark and unreadable. Beyond that it is a ledger treatment — tabular figures, status colour encoding decision state.

## 2. Component and state model

Two screens. **`CrListComponent`** loads the CRs visible to the current user (the mock API is org-scoped, so that filter is applied server-side) and renders one row per CR with an in-page status filter. **`CrDetailComponent`** takes the selected id as an `@Input`, loads the CR, and renders three read-only panels — the line-item diff, the totals with a signed delta, and the approval timeline — plus the actions.

Each component owns exactly one piece of async state: a `ViewState<T>` of `{ status: 'idle' | 'loading' | 'loaded' | 'empty' | 'error', data, error? }`. The template branches on `state.status`, so every state has an explicit rendered representation and there is no boolean-flag soup to keep in sync. The detail component adds two narrow fields: `submitting`, true only while an action is in flight, and `actionError`, which holds a failed action's message without disturbing the loaded CR.

Everything else the templates render is a **getter** derived from that state — `visibleRows`, `diff`, `timeline`, `deltaLabel`, `canApprove`, `canReject`. Angular re-reads getters each change-detection pass, so derived values cannot drift from their source the way a cached field would. They are kept pure: no side effects, no mutation.

## 3. Invariants I keep

| Invariant | How |
|---|---|
| **The UI never offers an action the user may not take.** | `canApprove` / `canReject` require `PENDING_APPROVAL` **and** `canApprovePolicy(user)`; the template binds both to `[disabled]` and `*ngIf`. |
| **No invalid action reaches the API.** | Both handlers re-check at the call site and return early. The `[disabled]` is the affordance; the guard is the control. Pinned by tests that call the methods directly, as if the button were bypassed. |
| **No duplicate action.** | `submitting` is set before the call and cleared in `finally`; both handlers return early while it is true. Two `approve()` calls on a 50 ms network produce one API call and one `APPROVE` audit entry. |
| **A failed action never rewrites the CR.** | `runAction` replaces `state` only on success. On failure it sets `actionError` and leaves `state` alone, so the status still reads `PENDING_APPROVAL` and the buttons become usable for a retry. |
| **The view never guesses the server's state.** | On success the component stores the `CrDetail` the API returned rather than patching the status locally. |
| **A stale response never lands.** | `load()` and `runAction` capture the id they were issued for and discard the result if `this.id` has changed since. |
| **The two panes agree.** | A successful decision emits `actioned`; the shell reloads the list, so a row's status never contradicts the detail pane beside it. |
| **The audit trail is never reordered.** | `getChangeRequest` returns `{ ...cr }` — a shallow copy — so `audit` is still the service's array. `timeline` sorts a copy. A test asserts the source is still newest-first after rendering. |
| **A rejection always carries a real reason.** | `Validators.required` + `notBlank`; the value is trimmed before it is sent. |
| **No blank screens.** | Every `ViewState` status has a rendered branch, and filtered-empty has its own message. |

## 4. Testing strategy

**DOM-level where the behaviour is a rendered one** — disabled buttons via `HTMLButtonElement.disabled`, the diff via the `data-kind` attribute, the timeline via rendered order, the filter by dispatching a real `change` event on the `<select>`, the reason by dispatching `input` on the textarea so the reactive control picks it up as it would from a user. `computeDiff` keeps its pure unit tests; the DOM test is a counterpart, not a replacement.

**Unhappy paths run through the mock, not real delays** — `failNext` for failures, `latencyMs = 50` for in-flight assertions. To assert mid-flight state I call the action without awaiting, run change detection, assert, then await.

**A host component where the wiring is the thing under test.** The `id`-change tests bind `[id]` through a real template, because that is what makes Angular call `ngOnChanges` — assigning `componentInstance.id` directly produces no change record and would have passed against the broken code.

**I checked the important tests can fail.** For the three guards carrying the most weight — the duplicate-action guard, the `ngOnChanges` reload, the stale-response check — I removed each and confirmed the matching test went red before restoring it.

**Deliberately skipped, given the budget:** a test for the error-state retry button, and tests for the demo shell. The shell now carries one behaviour of its own (forwarding `actioned` to reload the list); the component-side contract is tested, only the forwarding is not.

## 5. Assumptions and judgment calls

- **`description` is part of the diff comparison.** Fixture CR-2 ("Replace SKU-B supplier") has identical quantity, unit price and `delta: 0` — only the description changes. Comparing prices alone would report a supplier substitution as `unchanged`, which is exactly the amendment an approver most needs to see.
- **`canReject` reuses `canApprovePolicy`.** The convention defines `r` / `a` / `x` and no reject action, and rejecting exercises the same authority over the same CR. If the real contract adds one, this is a one-line change.
- **Approve stays rendered-but-disabled while the Reject block is removed entirely.** This is inconsistent, and it is inherited: the provided spec asserts `querySelector('.cr-actions__approve').disabled`, which requires the button to stay in the DOM, while the scaffold's Reject block is wrapped in `*ngIf`. I kept both rather than break a provided test. My own preference is one rule for both — visible and disabled — so a read-only user can see the actions exist and are not theirs.
- **Filtered-empty is distinct from an empty org.** `status === 'empty'` means the organization has no CRs; `.cr-list__no-match` means the filter excluded them all. Different situations need different messages.
- **`delta` is trusted from the API, not recomputed.** It is a server field carried on both `CrSummary` and `CrDetail`, and the list has no line items to derive it from — recomputing on the detail screen only would create a second source of truth for the same number on one of two screens. Deriving would make the detail pane self-consistent by construction; I would rather a server/client disagreement surface as a visible bug than be silently papered over.
- **Whitespace-only rejection reasons are rejected.** `Validators.required` treats `'   '` as present, but the reason lands on a permanent audit entry someone reads later to understand why spend was refused.
- **The list refreshes via an event, not a shared store.** The panes are siblings that each load their own data, so approving on the detail screen left the row reading `PENDING_APPROVAL` beside a pane reading `REJECTED`. The detail component emits `actioned`; the shell, which owns both, reloads the list. A store would scale better and not need the shell to mediate, but the event adds no dependency and no new concept. At a third screen this is the wrong call and I would switch.
- **Two guards on the same action.** The `[disabled]` and the early return overlap. I kept both because they do different jobs and the control has to sit where the call is made; the cost is that a reader must understand why the condition appears twice.
- **Six scaffold files ship failing `prettier --check`** (both templates, `cr-list.component.ts`, `cr-api.service.ts`, `fixtures.ts`, `index.html`). I left them and kept only my own lines formatted — running `npm run format` across the tree would have buried the real changes in unrelated reflows.

## 6. Where I used AI

I used Claude Code throughout, and I can explain and modify every line in this repo.

- **Orientation.** Angular is new to me — I am a backend engineer (NestJS / Kafka / Prisma). I used it to walk the scaffold file by file and translate Angular into terms I know: getters as computed properties re-read per change-detection pass, `TestBed` as a DI container for tests, `ViewState<T>` as a discriminated union over a request lifecycle.
- **Implementation and tests.** Drafting the component code and specs, then iterating. Every behavioural decision in §5 is mine; the diff-comparison call came out of reading fixture CR-2 and noticing the `delta: 0` supplier swap.
- **Review.** Two things it caught that I would have missed as a newcomer: that `getChangeRequest` returns a shallow copy, so sorting `audit` mutates the service's own array; and that the provided spec's `.disabled` assertion constrains Approve to stay in the DOM.
- **What I did not delegate.** The scoping, the invariants in §3, and verifying that the double-click test genuinely fails without its guard.

## 7. Notes on the real service contract

I did not build a backend — the brief rules it out. But building against the mock surfaced things I would want from the real service, and the UI assumes they exist:

- **Server-side status guard.** The mock's `transition()` has none: it will approve an already-`APPROVED` CR and append a second `APPROVE` entry. A real service should answer **409** for any transition out of a non-`PENDING_APPROVAL` state. My `submitting` guard is defence-in-depth for one browser tab; it cannot be the control.
- **Idempotency on approve/reject.** A retry on a flaky network must not produce two audit entries — an idempotency key, or a conditional update keyed on the current status.
- **Optimistic concurrency.** Two reviewers with the CR open should not both win; a version or `ETag` with `If-Match` makes the second lose cleanly with a 412 and re-read.
- **Policy enforced server-side.** The UI must never *offer* an action the user cannot take, but the API is what *stops* them. The mock already does this for org scoping — a cross-org read answers `Not found` — while leaving policy to the client.
- **Append-only audit.** Entries should only be added, never reordered — the same reason the UI sorts a copy.

## 8. What I'd improve with more time

1. **Accessibility pass.** The states use `role="status"` / `role="alert"`, but rows are clickable `<tr>`s with no keyboard affordance and the diff table has no caption or scope attributes. I left it rather than half-do it: `tabindex` on a `<tr>` without the right semantics is worse than an honest note, and doing it properly means reworking markup the brief asks me to preserve.
2. **Client-side optimistic concurrency** once the server exposes a version: send `If-Match`, and on a 412 show "someone else acted on this" and re-read.
3. **A test for the error-state retry button**, and a harness for the shell's user switcher so the permission matrix is covered end-to-end.
4. **One quirk in the provided mock, left untouched.** `failNext` is only consumed by `settle()`, so a call failing through `fail()` — a cross-org read — leaves it armed and poisons the next call. I did not fix it because the mock is the fixed contract my components are written against.
