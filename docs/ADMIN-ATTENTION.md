# The admin attention panel

One card on `/admin` answering one question: what needs a human right now?

Everything about the pipeline that moves money, runs automated review and pushes
to a third-party database was previously visible only in `/admin/activity`, which
is a raw audit table behind `requireSuperadminPage`. So the person who could see
a problem was the person who could not act on it, and the person who could act
saw nothing. Three concrete cases from the run that prompted this:

- An approval carrying more than the credit ceiling paid **zero**. No admin flag,
  no maker notice, an admin reading "+0 credits applied". It is audited now
  (`SUBMISSION_ACCEPTED` with `overCreditCeiling: true`), but only someone reading
  raw JSON would notice.
- An approval with no hours figure is audited as
  `SUBMISSION_APPROVAL_WITHOUT_HOURS`. Correct, and equally invisible.
- A maker spending credits in the shop logged nothing at all.

## Where it lives

| File | What it is |
| --- | --- |
| `lib/services/admin-attention-panel.ts` | The pure function. Plain data in, findings out. No database, no clock, no `Date.now` |
| `lib/services/admin-attention-panel.query.ts` | The queries that produce the plain data |
| `app/(admin)/admin/AttentionPanel.tsx` | The card |
| `tests/admin-attention-panel.test.ts` | 51 tests against the pure function |

The split is the point. Detection is reasoned about on its own and tested
without a database, and the query layer stays thin enough that a reviewer can
check it against the schema in one pass.

`detectAttention` takes one `AttentionPanelInput` and returns
`AttentionPanelResult`. Every check returns a finding or `null`, and the checks
run in a fixed array so the output order is the ranking below. There is no
sorting at render time, because a panel that reorders itself between loads is
harder to trust than one with a stable order.

## The checks, ranked by what it costs to ignore them

### 1. `zero-credit-award`, urgent

An `ACCEPTED` submission with `creditsAwarded === 0`.

Highest because it is money that a maker was promised and did not get, and
because every surface currently says the right thing. The submission reads as
accepted, the maker's own page reads as shipped, and the only record of the zero
is `creditsAwarded: 0` on the row.

The panel names which of the three causes applies: above the 2,000h ceiling
(which pays nothing by design), no hours figure on the approval at all, or so few
hours that it rounded down to no credits. A deliberate `approved_hours: 0` is
excluded, because Ari approving zero hours is a decision and
`lib/submission-accounting.test.ts` asserts it pays zero without complaint.

### 2. `ari-fraud-failed`, urgent

A submission Ari's fraud check returned `verdict: "failed"` for.

Second because it is the one finding here that a third party is actively
telling us about, and because the remedy (take credits back) is exactly the
kind of irreversible action an agent should never take on its own. Credits are
deliberately untouched by the webhook, so this list is the only place the
signal becomes visible to a human.

The detail splits the rows by what is actually at stake, because the right
response differs:

| State | What it means |
| --- | --- |
| paid | `creditsAwarded > 0`. Credits are out. Reversing is a deliberate admin action. |
| unpaid | No credits awarded. Ari failed it before the award, so there is nothing to take back. |
| no score | Ari reported no `trust_score` at all, which is not the same as a score of zero. |

A null trust score is called out separately on purpose: it is the case where
there is nothing to threshold on, and reading it as zero would make an
"unscored" submission look identical to a maximally-distrusted one.

See `docs/ARI-FRAUD.md` for why nothing here moves money automatically.

### 3. `ledger-drift`, urgent

A `User.creditsBalance` that disagrees with the sum of that user's
`CreditTransaction` rows, plus balances that have no movements behind them at
all.

Third because it is the check that makes every other credits number
untrustworthy if it ever fires. `addCredits`, `spendCredits`, `adjustCredits` and
`refundOrder` all write the ledger row in the same transaction as the balance, so
a disagreement means one of those transactions did not hold, and a maker on this
list can spend credits that were never earned.

Ranked below the fraud verdict only because nothing in the run has produced a
ledger disagreement yet.
It is a whole-table aggregate, so it is the most expensive check on the page.

### 4. `unified-handoff-incomplete`, urgent

An `ACCEPTED` submission with `ariDecision === "approved"` and a null
`unifiedSentAt`.

Third because the programme claims these hours through Unified, so a submission
that never landed is claiming nothing at all, and the maker has been told it
shipped. Three distinct causes, and the panel separates them because the fix
differs:

- A recorded `unifiedError`. The project page's "Push to Unified" button retries.
- A held `unifiedClaimedAt` with no record id. **The retry refuses** with
  "Another Unified push is already in flight" until the claim is cleared, so this
  needs a human to look at Airtable first.
- Neither of the above. Never attempted, and no record id exists.

Gated on `ariDecision === "approved"` deliberately. A submission that was never
approved is *expected* not to be in Unified, and `lib/services/admin-attention.ts`
already says so in `unifiedAttention`. Dressing that as a finding would put a
permanent false positive on the panel and train everyone to ignore it.

### 5. `unexplained-deflation`, urgent

A submission the webhook recorded `unexplainedDeflation: true` on, where
`hackatimeHours - ariApprovedHours >= 0.05`.

Fourth because the money has already moved and the only remedy left is an appeal,
which decays with time. R10 in `CONTEXT.md` records unexplained hour deflation as
one of the two most-cited YSWS failures from makers, so this is the check that
speaks to the reputation risk rather than the accounting one.

The flag is not stored on the row. It lives in the `SUBMISSION_ACCEPTED` audit
row's `afterValue`, which is why the query layer reads it. The arithmetic is
re-derived here so a flagged submission whose hours later changed is dropped
rather than reported.

### 6. `ari-send-failure`, watch

A recorded `ariSendError` on a submission that has not been settled.

Watch rather than urgent because **the maker already sees this**. `/me` renders
it through `noticeModel.ts`. The panel's contribution is the count: an admin does
not go looking for submissions that failed to forward, so without this the only
way to find out is for a maker to complain.

### 7. `stale-submission`, watch

A `SUBMITTED` submission older than `ATTENTION_STALE_DAYS`, currently 14.

Last of the submission checks because a slow review is not a defect. Ari sets its
own turnaround, and R11 records reviewer burnout as a named failure mode, so a
panel that treats a slow queue as an alarm trains people to dismiss it. It is a
watch item, and the detail says the oldest age rather than an estimate.

### 8. `approval-without-hours`, urgent, SUPERADMIN only

An audited `SUBMISSION_APPROVAL_WITHOUT_HOURS` on a submission still `SUBMITTED`
with no credits awarded.

Gated because the source is the audit log, and `/admin/activity` is SUPERADMIN
only. Surfacing it to an ADMIN would be new data crossing an authz line that
exists on purpose.

### 9. `unauthorized-attempts`, urgent, SUPERADMIN only

`UNAUTHORIZED_ACCESS_ATTEMPT` audit rows in the last 24 hours.

Gated for the same reason, and for a second one: the row names an actor, and an
actor is closer to PII than a count of submissions is. Only the count is ever
read. Two call sites write it (`app/actions/org.ts`, recipient details and
tracking token), so a run of them is worth reading.

## What was deliberately left out, and why

**`SUBMISSION_APPROVAL_ALREADY_SETTLED`.** A second approval arriving for an
already-settled submission. The webhook deliberately awards nothing, so there is
no money at stake, and Ari owns the extra decision. Counting it would add a row
that is never actionable here.

**Double-dip matches.** `Project.doubleDipYsws` is set by a check that explicitly
never blocks a submission. It is recorded for review, so it belongs on the project
page rather than on a panel that claims to be about things needing a person.

**`ShopOrder` rows stuck in `PENDING`.** Real, but the fulfillment queue at
`/admin/shop/fulfillment` is the surface built for it and an admin working a
pick-and-pack run is looking there. A count here would be a second, worse answer.

**`EmailDelivery` failures.** `EMAIL_FAILED` exists, and FINDINGS 3 says a
misconfigured `EMAIL_PROVIDER` fails silently in production. That is a real
finding, but it is a deployment configuration problem with a deployment
configuration fix, and it is recorded in `docs/FINDINGS.md` as deliberately
untouched this pass. Adding a panel row would not fix it and would widen the
panel.

**Order state transitions.** `ERROR` and long-lived `SENT_TO_HQ` states are
candidates. Every one of them is already on the order detail page and the
fulfillment queue, and the order reads are the most tightly org-scoped thing in
the admin panel. Touching them from the console landing page would put a
cross-programme read next to org-scoped data.

**Anything that needs a schema change.** Listed below rather than approximated.

## What I would add with a schema change

- **`Submission.zeroAwardReason`** (`CEILING` | `NO_HOURS_FIGURE` | `ROUNDED_TO_ZERO`
  | `ARI_APPROVED_ZERO`). Today the panel re-derives the cause from
  `ariApprovedHours` against `MAX_REVIEWABLE_HOURS`. That is correct right now and
  will drift the moment the ceiling changes or a fourth cause appears. One enum
  column, written in the same branch that computes the award, removes the guess.
- **`Submission.attentionResolvedAt`** plus a reason. Every one of these findings
  is currently unresolvable in place: an admin fixes the problem, reloads, and
  the row has vanished, so there is no record that anyone looked. A "resolved,
  by whom, when, and why" column is what turns this from a live list into an
  audit of attention paid.
- **`AuditLog` retention is 12 months.** A `SUBMISSION_APPROVAL_WITHOUT_HOURS`
  older than that is undetectable, and `approval-without-hours` reads a 200-row
  window of them. Nothing to change, but the window is a real ceiling on the
  check.
- **`CreditTransaction` has no index that helps a `groupBy` over `userId`.** The
  ledger check aggregates the whole table on every `/admin` load. An index would
  not help the aggregate, so this wants a materialised balance or a periodic job
  rather than an index.

## PII and authz

The constraint from R8 in `CONTEXT.md` is that convenience must never widen the
PII or authz surface. Four things enforce it:

1. **The query selects nothing that names anybody.** `SUBMISSION_SELECT` is
   thirteen scalar columns on `Submission`, no `include`, no `user` relation, no
   `title`, no `reviewReason`. The two tests that read the query file's source and
   assert no PII column and no maker relation fail if someone widens the select.
2. **The pure function's output type cannot carry PII.** A finding is an id, a
   severity, a count, three strings and an href. The tests serialise the whole
   result with a deliberately leaky input row carrying `name`, `email`,
   `recipientEmail` and a title, and assert none of it survives, and separately
   assert the finding's key set is exactly the seven declared.
3. **Two checks are SUPERADMIN only** and are withheld by the same flag in the
   pure function, not by the query layer alone, so the gate is testable without a
   database.
4. **No relation is read for a user at all.** The ledger check reads
   `creditsBalance` and an aggregate, which is not PII. Nothing joins to a
   `User`.

There is one judgement call worth naming. `unexplainedDeflation` reads the
`SUBMISSION_ACCEPTED` audit row, and `/admin/projects/[id]` already does the same
read for the same purpose (`unexplainedDeflations` at line 111 of that page).
So an ADMIN can already reach this fact, one project at a time. The panel makes
it a count. That is a widening of convenience, not of surface, and it is the only
one.

## Presentation

The empty state is a first-class state and says so: the card title becomes "All
clear", the headline is `Nothing needs attention.`, and the body names what was
checked and when. `ATTENTION_ALL_CLEAR_HEADLINE` is exported and asserted, so
"empty" can never quietly become an empty array with nothing rendered.

There is no `role="alert"` and no `aria-live` anywhere on the panel. Most of this
is informational and it must not shout on every page load. A test asserts both
absent.

Colours are the existing console ones. Severity uses `StatusBadge` with the
console's own `error` and `default` variants rather than a new badge, because
`docs/DESIGN.md` says restyle the variant in `components/ui`, not the call site.
The border is `--govuk-border`, the links inherit the blue link colour, and the
only red is `--govuk-red` on the count and the "Needs a person" badge. The link
carries `min-h-11`, so its target is 44 by 44 per the touch rule.