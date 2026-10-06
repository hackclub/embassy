# Services Layer

Business logic kept out of the framework (Next.js) layer, mostly so the rules can
be tested without a request.

Read this as a description of what is in the directory now, not as an
intention. Where a module does not keep to a principle below, the principle says
so rather than the module being quietly excused.

## What is actually here

Eleven modules and a barrel. Seven carry the `*.service.ts` naming and four do
not, and the naming is not a rule.

| Module | What it owns |
| --- | --- |
| `order.service.ts` | The `PassportOrder` lifecycle. `isValidOrderTransition` is the transition table, `updateOrderState` validates and then writes with a compare-and-set, `createOrderEvent` appends to the order feed. |
| `shop.service.ts` | The Embassy shop. `buyItemInTx` is the advisory-locked purchase, `buyItem` wraps it in a transaction, `refundOrder` credits back and cancels the linked passport order. |
| `credits.service.ts` | The credit ledger. `addCredits`, `spendCredits`, `adjustCredits`, all conditional so a balance cannot go negative, and all writing a `CreditTransaction` row alongside the balance change. |
| `fulfillment.service.ts` | The admin fulfilment queue. `summarizeQueue` and `parseBulkOrderIds` are pure; `fulfillOrders`, `reopenOrders`, `refundOrders` are the writes. This is the module that moves money back out, and it is the one most likely to be mistaken for shop code. |
| `email.service.ts` | Order email templates (escaped), the `EmailDelivery` log, `deliverOrderEmail` and `processEmailQueue`. |
| `raffle.service.ts` | The streak raffle. Ticket counts come from the same per-user-day query the leaderboard uses; `drawWinner` is pure and takes its randomness as an argument. |
| `streak-leaderboard.service.ts` | The daily-streak leaderboard, cached under `LEADERBOARD_TAG`. |
| `retention.ts` | Retention windows, the dry-run plan, and the purge. The only delete in the repo that runs unattended on a schedule. Run by `scripts/run-retention.ts`, which is a dry run unless `--apply` is passed. |
| `admin-attention.ts` | Pure formatting and policy for admin copy: Ari send failures, Unified handoff state, YSWS eligibility, unexplained hour deflation, and the settable-status list. No database. |
| `admin-attention-panel.ts` | The rules for what the admin home page lists as needing attention. Pure, given its input. |
| `admin-attention-panel.query.ts` | The reads that fill `AttentionPanelInput` for the panel above. |
| `index.ts` | A barrel re-exporting seven of the eleven. |

### The barrel is not the convention

Nothing imports `@/lib/services`. Every caller in the tree imports the specific
module it needs, which is the more useful behaviour anyway because the names
overlap (`refundOrder` in `shop.service`, `refundOrders` in
`fulfillment.service`; `ADMIN_SETTABLE_STATUSES` and `admin-attention-panel`
both sound like the same module). `index.ts` omits `raffle.service` and all
three `admin-attention*` modules. Treat it as a convenience that exists, not as
the list of what the directory contains.

### On "the only code that deletes"

`docs/LIB-SUBDIRS.md` calls this directory's `retention.ts` the only code in
the repo that deletes rows permanently. That is not quite true and the README
should not repeat it. `lib/hackatime.ts` and `lib/lapse.ts` delete `Account`
rows when a maker disconnects a provider, `raffle.service.ts` discards an
unpublished draw, and `shop.service.ts` cancels orders. What is true of
`retention.ts` is narrower and more useful: it is the only delete that runs
unattended on a schedule, the only one whose row count is decided by a date
window rather than by a person asking for something, and the only one that
deletes audit history. That is why it gets a floored window, a batch cap, a dry
run by default, and a statement that is asserted to parse.

## Where the rest of it lives

Recipient PII encryption is `lib/encryption.ts`. The README used to say
`app/actions/recipient.ts` applies it on write and the recipient page reads it
back. That is two of eight call sites. The others are
`lib/recipient-token.ts` (the recipient bearer token is stored as ciphertext
alongside its lookup hash), `lib/unified.ts`, `lib/hackatime.ts`, `lib/lapse.ts`,
`app/(site)/me/shop/page.tsx` and the admin fulfilment page.

Audit logging is `lib/audit.ts`, one implementation, with `auditLog` (throws) and
`auditLogSafe` (logs and continues). Nothing here writes audit rows by hand.

## Usage

```typescript
import { updateOrderState, isValidOrderTransition } from "@/lib/services/order.service";
import { buyItemInTx, lockUserPurchases } from "@/lib/services/shop.service";
import { deliverOrderEmail, processEmailQueue } from "@/lib/services/email.service";
import { summarizeQueue, refundOrders } from "@/lib/services/fulfillment.service";
```

## Principles, and where they hold

1. **Mostly framework-agnostic.** No `next/navigation` imports anywhere in the
   directory. There is exactly one `next/*` import:
   `streak-leaderboard.service.ts` takes `unstable_cache`. It has to. The route
   it serves is dynamic, because `app/(site)/me/layout.tsx` sets
   `export const dynamic = "force-dynamic"` and the leaderboard sits under it,
   so nothing about a page render is reusable. The writers in
   `app/actions/me.ts` expire `LEADERBOARD_TAG` directly rather than calling
   `revalidatePath` on the leaderboard, which is what a dynamic route needs.
   Without the cache, a full-table `GROUP BY` over `JournalEntry` ran on every
   page load. Anything else added here needs a reason as good as that one.

2. **Single responsibility.** Holds for the seven service modules. It does not
   hold for `retention.ts`, which is both the retention policy and the scheduled
   delete, or for `admin-attention-panel.ts`, which is presentation copy rather
   than a service. Both earn their place.

3. **Type-safe.** Prisma types and explicit interfaces throughout. The one
   place the compiler cannot help is raw SQL: `retention.ts` builds a CTE by
   hand, so its statement is checked by rendering it and asserting on the
   result rather than by types.

4. **Race-safe.** Read-then-write guards use conditional updates or advisory
   locks (`pg_advisory_xact_lock` in `shop.service`, `updateMany` with a status
   or balance predicate everywhere else), never bare check-then-act. Two
   exceptions worth knowing: `retention.ts` locks with `FOR UPDATE ... SKIP
   LOCKED` inside one statement, which is the same guarantee, and
   `adjustCredits` opens its own transaction rather than joining a caller's.

5. **Auditable, in three different ways, and only one of them is here.** This
   is the principle most in need of the caveat.

   - Credits and shop write `AuditLog` rows from inside the service, in the same
     transaction as the balance change: `CREDITS_AWARDED`, `CREDITS_SPENT`,
     `CREDITS_REFUNDED`. A failed audit write rolls the balance write back.
   - `adjustCredits` does not. Its single caller, `adjustCreditsAction` in
     `app/actions/admin.ts`, writes `CREDITS_ADJUSTED` itself in the same
     transaction, because the service has no idea who the actor is. That is the
     better design, not an omission.
   - `order.service.ts` writes `OrderEvent`, a per-order feed, not `AuditLog`.
   - `fulfillment.service.ts`, `raffle.service.ts`, `retention.ts` and
     `admin-attention*` write no audit rows at all. `refundOrders` reaches
     `AuditLog` only indirectly, through `shop.service`'s `refundOrder`, and
     only when the order actually spent credits. A zero-credit shop order that
     is fulfilled or refunded leaves no trace in either log.

   So the guarantee is: delivery and credit statuses reflect what actually
   happened, and the admin action modules own the audit trail for anything the
   service cannot attribute. Do not read "mutations create audit logs" as a
   property of this directory.