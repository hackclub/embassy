# lib subdirectories

Three directories that do not fit the rest of `lib/`. `lib/services/` is a
layer, `lib/email/` is one subsystem, `lib/pixel/` is on its way out.

## lib/services/

Business logic with the framework lifted out. Anything here that touches money,
creates a real order, or deletes a row is written so the caller cannot make it
unsafe by accident.

### Does it match `lib/services/README.md`?

Mostly, with two things to know.

The README's file list is short. It names four services and there are nine, so
`fulfillment.service.ts`, `retention.ts`, `raffle.service.ts`,
`streak-leaderboard.service.ts` and `admin-attention.ts` are undocumented there.
The four it does describe are described accurately.

Principle 1, "framework-agnostic, no `next/cache` imports", is not true.
`streak-leaderboard.service.ts` imports `unstable_cache` from `next/cache` and is
the one service that has to, because the route it serves (`/me/layout.tsx`) is
`force-dynamic` and `revalidatePath` on it does nothing. Everything else in the
directory is framework-free.

Principle 5, "auditable, mutations create audit logs", is true of the callers
rather than the services. `credits.service.ts`, `shop.service.ts`,
`fulfillment.service.ts` and `order.service.ts` write no audit rows. The action
modules in `app/actions/` do it in the same transaction, which is the right split
but is not what the README implies.

### credits.service.ts

The credit ledger. Every balance change goes through here so that a `User`
row and its `CreditTransaction` row cannot drift.

Four functions, and they are not interchangeable.

`getBalance` and `getTransactionHistory` are reads. They do not take a
transaction client, so calling them from inside one reads through a second
connection and will not see uncommitted rows. Do not use them to check a
balance you are about to spend in the same transaction. `spendCredits` is the
conditional update that does the checking.

`spendCredits` debits with `updateMany` guarded on
`creditsBalance >= amount`, so two concurrent spends cannot overdraw. If the
guard matches nothing it throws an `Error` with `code: "INSUFFICIENT_CREDITS"`.
Callers are expected to test that code, not the message.

`adjustCredits` is the admin path. Two things a caller has to get right.

It refuses to take a balance below zero, and it refuses zero and non-integer
amounts. Both throw, and the below-zero case carries the same
`INSUFFICIENT_CREDITS` code. `app/actions/admin.ts` maps that code to
"That would take the balance below zero."

It is not idempotent, so pass the transaction in. The fourth argument is a
`Prisma.TransactionClient`; supply it and the caller owns commit and rollback,
so the balance move and the audit row either both exist or neither does. Omit it
and the function opens its own transaction, which means an admin's audit write
lands outside it. That was the actual bug: a transient failure between the two
returned a 500 for an adjustment that had already been applied, the admin
retried, and the adjustment applied twice. There is no idempotency key, so a
retry is a second adjustment. `MAX_CREDIT_ADJUSTMENT` in `lib/constants.ts`
caps a single adjustment at 100,000; that cap is enforced by the action's zod
schema, not here.

`addCredits` is the Ari payout path and takes an optional transaction client,
which both real callers (`app/api/webhooks/ari/route.ts` and
`scripts/settle-approved.ts`) supply. Note it defaults to the global `prisma`
client, which means the ledger insert and the balance increment are two
autocommit statements. Nothing today calls it without a transaction, but the
default is the trap. Prefer passing one.

### shop.service.ts

Buying and refunding. This is the only place a user spends credits.

`buyItemInTx` takes the transaction as its first argument and is the one to
call. It takes the per-user advisory lock itself, so a caller must not lock
separately first (harmless, but it is already done). Its order of operations is
load-bearing: lock, re-read the item, check stock, check balance, check the
per-user limit, create the `ShopOrder` as PENDING, spend the credits, then
decrement stock with a second conditional `updateMany`. Stock goes down last, so
a lost race on stock surfaces as `"<name>" just sold out.` after the order row
exists. The transaction is what makes that safe.

The stock field is nullable and negative means unlimited. Both the read check
and the write decrement test `stock !== null && stock >= 0`, so a negative value
is treated as "not tracked" rather than "out of stock". Same for `maxPerUser`.
Setting either to a negative number to disable the limit is the existing
convention, not a bug to fix.

`buyItem` opens its own transaction. It is a convenience wrapper for a caller
with nothing else to do in the same unit. `app/actions/me.ts` uses
`buyItemInTx` because the passport purchase and the shop purchase have to be one
commit.

`refundOrder` is the dangerous one. It is the only function in the repo that
gives credits back, restocks, and cancels a linked passport order.

It claims the cancellation first, with `updateMany where status: "PENDING"`. If
that matches nothing it reads the current status to tell the two failure cases
apart: `already_cancelled` versus `not_refundable`. A FULFILLED order cannot be
refunded, on purpose. The prize has already gone out, so refunding would pay the
buyer back and put the stock back on sale at the same time. Returning a shipped
prize is a separate operation and does not exist yet.

The passport branch matters and is easy to miss. If the refunded item's category
is `"passport"`, the linked `PassportOrder` is moved to `CANCELLED` unless it is
already DELIVERED, CANCELLED or ERROR. Without that, a refunded passport stays
active, the buyer keeps the passport and the refunded credits, and the active
order blocks them buying another. The literal `"passport"` is duplicated in
`app/actions/me.ts`. If the category is ever renamed, both places have to change
together.

`refundOrder` opens its own transaction and cannot be composed into a larger
one. `fulfillment.service.ts` works around this by calling it per order.

### fulfillment.service.ts

The admin queue for handing prizes over. Shop orders carry one
PENDING/FULFILLED/CANCELLED flag, so the whole service is thin on purpose: claim,
undo, refund. Every mutation is a conditional `updateMany` so two admins working
the same queue cannot both win.

`fulfillOrders` claims a batch in one transaction, one conditional update per
id. The returned `fulfilled` array is exactly what this call won; anything a
concurrent admin took first is in `skipped`. Do not present `skipped` as an
error. A missing `note` in a later batch does not erase an earlier one.

`reopenOrders` and `reopenOrder` put fulfilled orders back and clear
`fulfilledAt`, `fulfilledById` and `fulfillmentNote` so a reopened order does not
keep claiming to have been posted. Reopening is a correction, not a refund:
credits are untouched. `CANCELLED` is terminal in
`canTransitionFulfillment`; un-cancelling goes through `refundOrder` instead.

`parseBulkOrderIds` is the input filter for a bulk form. It trims, drops
non-strings, drops anything not matching `/^[A-Za-z0-9_-]{20,64}$/`, collapses
duplicates and caps at 100. The pattern is `cuid()`-shaped but loose enough that
a future `uuid()` does not fail. The cap is a write bound, not a taste decision.

`refundOrders` is deliberately not one transaction. `refundOrder` commits per
order, so wrapping the batch would roll back refunds already handed out the
moment one order is bad. The result splits `refunded` from `failed` and the
action module reports both counts. It only stamps `cancelledAt` and
`cancelledById`, which `refundOrder` has no business knowing about.

### retention.ts

Data minimisation, and the only code in the repo that deletes things
permanently. Run by `scripts/run-retention.ts` (a dry run unless `--apply` is
passed) and by nothing else. There is no archive, so every decision below is
about bounding the damage of a bad run.

Windows come from `RETENTION_AUDIT_MONTHS`, `RETENTION_EMAIL_MONTHS` and
`RETENTION_RECIPIENT_PII_MONTHS`, defaulting to 12, 12 and 6. The floor is
`RETENTION_MIN_MONTHS = 1` and an out-of-range window throws rather than being
clamped. The reason is `Date#setMonth`, which truncates its argument: a
sub-month value collapses to the current month, the cutoff becomes "now", and
one run wipes the audit trail and the email log. A silently clamped value would
purge with a window nobody asked for, so it refuses. A value of zero or a
non-numeric value falls back to the default instead, which is safe because
zero months of retention is not a window anybody sets on purpose.

Deletes are capped at `RETENTION_PURGE_BATCH = 1000` rows per statement and
loop until a batch comes up short. `purgeInBatches` logs a warning on every full
batch, because a full batch is not proof there is more to delete.

The PII scrub is a single raw statement, atomic including the ciphertext and
its lookup hash, so a half-scrubbed order is not a reachable state. It locks
eligible parents with `FOR UPDATE OF o SKIP LOCKED` before touching children, so
a reopened order cannot slip between the read and the write and a concurrent
sweep skips rows rather than blocking. It deliberately does not move
`updatedAt`, because anonymising is not order activity and must not postpone
another sweep of late-arriving child PII.

`SCRUB_STATES` at the top of the file lists the terminal states as enum values
and the same three states are written as string literals inside the CTE. Both
copies have to change together; there is no test that would catch a drift.

`previewRetentionPurge` counts without deleting. Its `scrubEligibleOrders` is an
upper bound on purpose: it does not repeat the scrub's eligibility predicate,
which also covers PII that lives only in `PassportRecipient` or `Shipment` rows.
Over-reporting is safe there. A drifted copy of the real predicate would
under-report, which is not.

### The rest

`order.service.ts` is the `PassportOrder` lifecycle. `updateOrderState`
validates the transition and then writes with a compare-and-set on
`(currentState, status)`, so a concurrent writer cannot invalidate the transition
that was just checked or have its status silently overwritten. It throws
`InvalidOrderTransitionError` on a refused move and a plain `Error` if the row
changed underneath. `DELIVERED` is final; `CANCELLED` and `ERROR` recover only
into `RECIPIENT_DETAILS_RECEIVED`. `currentState` carries the lifecycle and
`status` is only the PENDING/CONFIRMED/SHIPPED fulfilment flag, so a status
change is not a state change.

`email.service.ts` is covered under `lib/email/` below.

`streak-leaderboard.service.ts` computes the leaderboard from a grouped query
over `JournalEntry` rather than a Hackatime call per maker, and caches the
result under `LEADERBOARD_TAG`. Rows with no measured time are excluded: an
unmeasured day is an unknown day, not a zero-hour one. The 300-second
`revalidate` window is a backstop; the journal writers in `app/actions/me.ts`
expire the tag themselves. The one field to be careful with is `name`: it is
`displayName` only, never `User.name`, because the leaderboard is a shared
surface and `name` can hold a legal name.

`raffle.service.ts` gives one ticket per day of current streak and draws
weighted by tickets. `drawWinner` takes a `rand` function returning [0, 1) so the
draw is testable; the real one is `randomInt`. `publishRaffleDraw` and
`discardRaffleDraw` both filter on `publishedAt: null`, so a published draw
cannot be published or discarded twice.

`admin-attention.ts` decides what an admin sees about one submission. It is
framework-free so the same functions run on the server page and in the client
list, which is also why `reviewReasonSchema` and `ADMIN_SETTABLE_STATUSES` live
here and not in the `"use server"` action module, which cannot export a
non-async value. `ACCEPTED` is deliberately not admin-settable: credits are the
payout, so approval is Ari's to return, and a hand-written ACCEPTED blocks the
real webhook path. `AttentionTone` is `error` or `neutral` and nothing else.

## lib/email/

Two layers. `lib/email/` picks a provider and records what happened.
`lib/services/email.service.ts` holds the templates and the queue.

### What a caller actually does

Almost nobody calls `lib/email/send.ts` directly. The entry point is
`deliverOrderEmail(orderId, kind)` in `lib/services/email.service.ts`, called
after an order is created, after recipient details land, and when it ships or is
delivered. It never throws: it catches everything and reports to Sentry. A
caller can therefore fire it without a try/catch and without treating failure as
a reason to fail its own request.

`kind` is one of `created`, `details`, `shipped`, `delivered`. The first two are
not deduplicated. `shipped` and `delivered` check for an existing
`EmailDelivery` for the order and event type first and return if one is there,
because those two fire from a state-change action an admin can replay.

### Queued, not inline

This is the part a caller depends on. Mail is not sent inline in the normal
case.

With `FEATURE_EMAIL` unset or anything other than `"true"`,
`deliverOrderEmail` writes an `EmailDelivery` row with status `pending` and
returns. Nothing is sent. The message waits.

`processEmailQueue` is what sends it. It reads up to 10 pending rows and up to
10 failed rows with `attempts < 3`, renders a template for each, and calls the
provider directly. It runs from `.github/workflows/email-queue.yml` on a cron
at minutes 7 and 37 past every hour, and from the admin button behind
`processEmailQueueAction`. The workflow skips entirely unless the repo variable
`FEATURE_EMAIL` is `true`.

With `FEATURE_EMAIL=true`, `deliverOrderEmail` sends inline through
`sendEmail` and records the outcome. The queue still exists and still retries.

So the same `EmailDelivery` row is written by two different code paths with
different status semantics. `pending` means "queued, not tried". `failed` means
"tried and did not work". `attempts` is incremented by
`updateEmailDeliveryStatus` on every call, and the retry query stops at 3, so a
message gets three tries across queue runs and then sits in the log as `failed`
forever. There is no dead-letter handling and no admin requeue beyond the button
draining the same query.

A failure in the queue is audited as `EMAIL_FAILED` on the `EmailDelivery`
entity with actor `system`. An inline failure in `sendEmail` is only logged and
reported to Sentry; the row is written as `failed` and the queue will pick it
up on the next run.

### Providers

`getProvider()` in `lib/email/send.ts` reads `EMAIL_PROVIDER` and returns one of
two. Both provider modules are behind a dynamic `import()` so neither is in the
initial chunk. An unrecognised value throws.

`providers/mailpit.ts` is the local dev sink. It POSTs to
`${MAILPIT_URL}/api/v1/send` and returns a synthesised id. Mailpit is also the
default when `EMAIL_PROVIDER` is unset, which means a production deploy that
forgets to set it will quietly deliver to localhost and report success.

`providers/loops.ts` is the real provider. It throws unless `LOOPS_API_KEY` is
set, and it sends only two things: the recipient address and `dataVariables`
(which carry `orderId`). The subject, HTML and text the templates built are
discarded. The body is rendered from a template in the Loops dashboard,
identified by `LOOPS_TX_RECIPIENT_FORM_ID`. If that variable is unset it posts
an empty `transactionalId` and Loops rejects. So with the Loops provider nothing
written in this repo reaches the recipient except their address. A copy change
in `email.service.ts` has to be made in the Loops dashboard too, and the two can
drift with nothing here to notice.

`lib/email/templates.ts` is not used by anything. It is a second, unescaped
copy of the recipient-form email.

### What a caller must get right

Every `generate*Email` function takes an order and returns
`{subject, html, text}`. The HTML interpolates user-supplied values through the
module's own `esc` helper. A new template that interpolates anything without
`esc` is an injection. The `text` bodies are unescaped, which is correct for a
plain-text part.

`deliverOrderEmail` returns early and writes no row when the order has no
`recipientEmail` or no decryptable `recipientToken`. A missing email is not an
error and not recorded, so there is nothing to find afterwards.

`processEmailQueue` maps event types to templates with an if/else chain, and
`STATUS_CHANGED` renders the delivered email. There is no way to tell from the
row which template a pending message will get.

`EmailDelivery` carries `@@unique([orderId, eventType])`, so one row per order
per event type, ever. `shipped` and `delivered` respect that. `created` and
`details` do not check, and `app/actions/org.ts` and `app/actions/recipient.ts`
each have a path that fires `details` for an order. A second one sends the mail,
then fails to record it, and the failure is swallowed.

## lib/pixel/

An elaborate pixel-art treatment. `docs/DESIGN.md` records it as being retired
rather than repaired, because git history shows it was deliberately reverted once
already (commit `bed16fe`). Do not polish it and do not add to it. What follows
is so whoever removes it knows what breaks.

### What each module renders

`greeting.ts` picks a time-of-day greeting for the `/me` page. Pure, no DOM.
Pool by hour, seeded on day + hour + 20-minute block so the page does not
reshuffle on re-render, `{name}` templates dropped when the account has no
display name. The only module here that is text rather than decoration.

`dither.ts` is a Fisher-Yates shuffle of pixel indices. That is the whole file.

`gliderSim.ts` runs Conway's Game of Life in WebGL2: a Gosper glider gun firing
into an ordered-dither band. Ported from `purduehackers/site2026`. 832 lines,
most of it GLSL in template literals.

`ditherBand.ts` is the same dither band as a static SVG mask, so a hero that
cannot start WebGL still gets the gradient. It duplicates the Bayer matrix, the
ramp and the waterline from `gliderSim.ts`; if one changes, the other has to.

`PixelBlast.ts` is a WebGL2 Bayer-dithering overlay driven by three.js, with
click ripples and an optional `postprocessing` liquid distortion. The
`postprocessing` import is type-only plus a dynamic import inside the
`opts.liquid` branch, and every current caller passes `liquid: false`, so
`postprocessing` is not in the initial chunk.

`pixelTrail.ts` is a cursor trail: radial gradient stamps into a small canvas
that CSS upscales with `image-rendering: pixelated`.

### What depends on it

Nothing outside `lib/pixel/` and `app/` imports these modules except through the
components below. That is the whole blast radius, and it is smaller than it
looks.

Live, in production right now:

- `greeting.ts` from `app/(site)/me/page.tsx`. One call, one string.
- `dither.ts` from `app/(site)/me/skin/PixelButton.tsx`, which is used by six
  files under `app/(site)/me/`: `page.tsx`, `error.tsx`, `NewProjectButton.tsx`,
  `ProjectForm.tsx`, `ProjectCard.tsx`, `LogComposer.tsx`. Every button and
  submit control on the maker's own pages is a `PixelButton`. This is the widest
  reach in the directory, and it is one function.
- `gliderSim.ts` and `ditherBand.ts` from `app/(site)/me/skin/GliderHero.tsx`,
  reached from `MeBackdrop.tsx`, which `app/(site)/me/layout.tsx` renders around
  every `/me` page. `MeBackdrop` passes `dither={false}`, so `GliderHero` renders
  the sim with `ditherRows: 0` and `DitherBand` never mounts. The static band is
  therefore already dead at runtime, though the module is still imported and
  typechecked.

Reachable from components nothing renders:

- `PixelBlast.ts` from `app/components/LandingPixelBackground.tsx` and
  `app/components/FooterDither.tsx`. Neither component is imported by any file in
  `app/`. `app/components/Footer.tsx` no longer renders `FooterDither`. Both
  components are dead.
- `pixelTrail.ts` from `app/components/PixelTrail.tsx`. Not imported by any file
  in `app/`. Dead.

So the removal order that leaves the app working is: delete
`app/components/LandingPixelBackground.tsx`, `app/components/FooterDither.tsx`
and `app/components/PixelTrail.tsx`, then delete `lib/pixel/PixelBlast.ts` and
`lib/pixel/pixelTrail.ts` outright. At that point `three` and `postprocessing` have
no importer in the repo and can come out of `package.json` too. `ditherBand.ts`
can go with `DitherBand.tsx` and its `dither={true}` prop, or stay, since it is
one unused import. `gliderSim.ts` and `dither.ts` are the last two, and both are
in use on `/me`.

Removing the directory is not cosmetic. `app/(site)/me/layout.tsx` wraps every
`/me` page in `MeBackdrop`, and `MeBackdrop` returns either a plain white section
or `GliderHero`. Retiring the treatment means changing `MeBackdrop` to always take
the plain branch, which is where the layout's own padding comes from too.

## Tests worth knowing about

Most of the `lib/*.test.ts` files explain themselves through their assertions.
Four encode a rule the test name does not give away.

`lib/journal-time.test.ts` pins the rule that journalled time is a delta, not a
total. The first entry for a project claims everything Hackatime holds; each
later entry claims only what is new since the sum of prior claims. Time is never
re-claimed and never goes negative when Hackatime's own total shrinks. An
outage, an unlinked account or a project with no Hackatime link must still save
the journal, with `capturedSeconds: null` and a `claimStatus` of `unavailable`,
`unlinked` or `no-project`. Anyone who changes this has to keep the save path
working when the claim does not.

`lib/same-origin.test.ts` pins that a missing `Origin` header is accepted, because
that is what a browser sends on a same-origin form POST. It also pins the
anchoring rules behind a reverse proxy: the check uses the first entry of
`X-Forwarded-Host` and derives the scheme from the request URL when no proto is
forwarded, and it refuses a base URL with a trailing slash. An attacker cannot
borrow the real host by sending a forwarded Host header, and there is a test for
exactly that.

`lib/avatar.test.ts` has a rule the names do not give: every host under "must not
dial" is one reachable from inside the app's own network. `172.32.0.1` is
deliberately in the "must dial" list as the load-bearing case, one address past
the end of RFC1918 172.16/12. A filter written too strictly is an outage, one
written too loosely is a bypass.

`lib/services/retention.test.ts` runs the purge in a child process so it can
assert on the floor refusing to run at all, and on the exact sequence of
`deleteMany` calls. It is the only thing standing between a typo in an env var
and an empty audit table.
