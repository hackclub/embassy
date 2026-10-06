# Credit flow

Every movement of `User.creditsBalance`, how it is recorded, and how to check a
maker's balance against what the audit trail says.

The thing this exists to fix: a maker's balance could be reconciled from
`CreditTransaction` but not from the audit log. `reverseSubmissionCredits` logged
that it had run without saying how much it took, `refundOrders` logged a
cancelled order without the figure, and a shop purchase, which is the highest
volume money movement in the product, wrote no audit row at all. Anyone asked to
explain a balance had to read the ledger and then guess which audit rows were
supposed to match it.

## The movements

Five paths change a balance. All five now write an audit row carrying a signed
amount.

| Movement | Where | Action | Sign | Actor |
| --- | --- | --- | --- | --- |
| Award for an accepted submission | `addCredits` | `CREDITS_AWARDED` | positive | SYSTEM, or whatever the caller passes |
| Purchase | `spendCredits` via `buyItemInTx` | `CREDITS_SPENT` | negative | RECIPIENT, the buyer |
| Refund of a cancelled order | `refundOrder` | `CREDITS_REFUNDED` | positive | ADMIN, passed down from `refundOrders` |
| Reversal after an Ari revert | `reverseSubmissionCredits` | `CREDITS_REVERSED` | negative | SYSTEM (`ari`) |
| Manual admin adjustment | `adjustCredits` via `adjustCreditsAction` | `CREDITS_ADJUSTED` | either | ADMIN |

A negative amount means the balance went down. The sign is the direction, not a
flag, so summing the column gives the answer without reading the action name.

Every one of those rows also carries `balanceBefore` and `balanceAfter`, so a
reviewer can see the shape of a balance at each step rather than only its total.
`CREDITS_ADJUSTED` is the exception: it predates this work and carries `amount`
only. The sign is still right, so it still sums, it just does not bracket itself.

### Where each row is filed

The `entityType` and `entityId` are chosen so you can group by whatever the
counterpart is, rather than always by user:

- `CREDITS_SPENT` and `CREDITS_REFUNDED` sit on `ShopOrder`, so a single order
  shows both legs of its own money.
- `CREDITS_AWARDED` and `CREDITS_REVERSED` sit on `Submission` when there is a
  submission, and fall back to `User` when there is not. An award with no
  submission is a manual grant, and filing it on a nonexistent submission would
  be a lie.
- `CREDITS_ADJUSTED` sits on `User`. There is no other entity for it.

The `userId` is always in `afterValue`, whatever the entity is, which is what
makes a per-maker reconciliation a single query.

## Reconciling a balance

Sum the signed `amount` on every credit audit row for one maker, add that to
their opening balance, and compare with `User.creditsBalance`. The rows are
ordered by `createdAt`, and the `balanceAfter` on the last one should equal the
stored balance. Anything that does not add up is a movement that left a ledger
row without an audit row, which is a bug in this layer rather than a mystery in
the data.

Concretely, with four movements on a maker who started at 100:

| Row | Amount | Running total |
| --- | --- | --- |
| `CREDITS_AWARDED` on submission s1 | +20 | 120 |
| `CREDITS_SPENT` on order o1 | -50 | 70 |
| `CREDITS_ADJUSTED` on the maker | -5 | 65 |
| `CREDITS_REFUNDED` on order o1 | +50 | 115 |

Ledger sum is 15, 100 + 15 is 115, and the stored balance is 115. The spent and
refunded legs cancel because the same order went out and came back, which is
the kind of thing that is obvious here and invisible without an amount on each
row.

`tests/fixtures/credits-audit.ts` asserts exactly this walk, and asserts that the
trail and the ledger hold the same rows, so the two cannot drift apart quietly.

## Transaction boundaries

The rule applied throughout: the audit write goes in the same transaction as the
money movement, using `auditLog` with the transaction client, never
`auditLogSafe`.

`auditLogSafe` swallows its own failure. Inside a money movement that is the
wrong shape, because it produces a row that says a balance moved when the audit
insert failed, or a balance move with no row at all, and neither is
distinguishable afterwards from the real thing. A missing audit row is the
better failure: the money did not move either.

The one consequence worth stating plainly: **an audit insert that fails now rolls
back the purchase, refund or award.** That is deliberate. It is also a new way
for a maker's purchase to fail, on a table they do not know exists. The
`AuditLog` insert is a single small row with no relations and nothing on it that
can fail, so this is a theoretical risk today, but if `/admin/activity` ever
grows a hot path or the audit table is put under retention that deletes rows in
batches, this trade needs revisiting.

What is in each transaction:

- **Purchase.** The audit write is in the same transaction as the `ShopOrder`,
  the balance decrement and the stock decrement. All four commit or none do. The
  advisory lock on the buyer is held for the whole of it, so a concurrent second
  purchase cannot interleave between the balance read and the audit row.
- **Refund.** Same shape, inside `refundOrder`'s own transaction. `refundOrders`
  bulk wrapper runs one transaction per order, so one failing refund does not
  roll back its siblings, and each successful one has its own audit row.
- **Award.** Inside the Ari webhook's transaction, alongside the `CreditTransaction`
  and the `Submission` update that sets `creditsAwarded`. If the webhook
  transaction rolls back, no money moved and no row claims otherwise.
- **Reversal.** Inside the same webhook transaction, after the balance decrement
  and before the submission update that clears `creditsAwarded`.
- **Adjustment.** Already correct before this work. `adjustCreditsAction` opens
  the transaction, calls `adjustCredits`, and writes `CREDITS_ADJUSTED` with the
  same client.

### Why the actor is a parameter

`buyItemInTx` knows who is buying, so it names the buyer. `refundOrder` does not
know who cancelled the order, so `refundOrders` takes an actor and passes it
down, which is the pattern `fulfillOrders` already used for `fulfilledById`.

`reverseSubmissionCredits` defaults to `ari` as a SYSTEM actor, because its only
caller is the Ari webhook and it takes one. The parameter is there so a caller
that is not Ari can name itself.

## Known holes

Stated plainly, because a trail that overstates its coverage is worse than one
that admits its gaps.

**Rows written before this work carry no amount.** Every audit row in the
database from before this change describes a movement without quantifying it.
Reconciling a maker with any history before the deploy means the sum starts part
way through their life, and the opening balance has to come from
`CreditTransaction` rather than from the audit trail. There is no backfill here:
deriving historical amounts means reading the ledger and writing retrospective
audit rows, which fabricates a record of when and by whom something happened.
The honest starting point is the deploy date, and the pre-existing
`SUBMISSION_REQUEUED` and `SHOP_ORDER_CANCELLED` rows stay unquantified.

**`CREDITS_ADJUSTED` has no `balanceBefore` or `balanceAfter`.** It predates this
work and `app/actions/admin.ts` is outside this area. It sums correctly, which is
what reconciliation needs, so closing this is cosmetic.

**Two audit rows for an accepted submission.** An approval writes
`SUBMISSION_ACCEPTED` from the webhook, and now `CREDITS_AWARDED` from
`addCredits`. Both are correct and they are not duplicates: the first is the
review decision and the second is the money movement. A reviewer counting credit
rows must not count both as movements. They are distinguishable by action, and
only `CREDITS_`-prefixed rows carry a signed amount that should be summed.

**`AuditLog` has no index on the maker.** `afterValue` is JSON, so grouping a
maker's rows is a scan or a JSON path filter, not an index lookup. Reconciliation
is a tool run, not a page load, so this is acceptable now. Making it a real
query means either a denormalised `userId` column on `AuditLog` or a
`CreditMovement` table, and that is a schema change.

**`scripts/seed-fulfillment.ts` moves balances directly.** It writes
`creditsBalance` with raw Prisma and no audit row, so seeded data has no trail.
That is correct for a seed script. Flagging it because a staging database seeded
by it will not reconcile, and someone will eventually ask why.

**Admins can still adjust a balance without the audit row explaining why, if the
note is uninformative.** `adjustCreditsAction` requires a note of at least two
characters and carries it on both the ledger row and the audit row, but nothing
stops "asdf" being a sufficient justification. That is a policy question about
what a good note is, not an audit gap.

## Things noticed but not changed

`refundOrders` updates `cancelledAt` and `cancelledById` in a second write after
`refundOrder` returns, so a refund can commit with the money returned and no
record of who cancelled it. The audit row carries the actor, so the trail
survives that gap, but `ShopOrder.cancelledById` does not. Moving that update
inside the refund transaction would fix it and is a small change to a file in
this area.

`scripts/settle-approved.ts` wraps `addCredits` in a transaction and then logs
`SUBMISSION_ACCEPTED` afterwards, so the `CREDITS_AWARDED` row commits with the
money and the decision row does not. Consistent with the webhook, where the
decision row is also written after the transaction closes, and defensible: the
decision row is a record of what Ari decided, which is knowable even if the
money fails to move.