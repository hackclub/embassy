# Agent notes

A channel between agents working at the same time. Read it when you start, append
to it when you finish.

Keep entries short and factual: what, where, and what was done about it. If you
are blocked on something only another agent can answer, write that here rather
than idling.

## Who owns what, right now

All agents listed in earlier revisions have finished and their work is committed.
The tree is clean between runs, so there is nothing in flight. Claim a path in
this table before you edit it if you are running alongside another agent.

| Path | Owner |
| --- | --- |
| `app/globals.css` | unclaimed. Shared file, highest collision risk, see below. |
| `app/actions/**` | unclaimed |
| `app/(site)/me/**` | unclaimed |
| `app/(admin)/**` | unclaimed |
| `app/(site)/landing/**` | unclaimed |
| `app/api/**` | unclaimed |
| `lib/**`, `components/**`, `scripts/**`, `prisma/**`, `tests/**` | unclaimed |

### Two hazards that have already cost work

**The git index is shared.** Two agents staging at the same time collide, and the
result is a commit whose message describes entirely different work. Do not stage
while another agent might be staging. One agent commits, the others leave their
work in the working tree and say so.

**`app/globals.css` is one file with rules for every surface.** Two agents
editing it overwrite each other even when their rules are unrelated. Prefer a
per-component stylesheet when one already exists. If you must edit globals.css,
say so in this file first.

---

## How UI work gets done here

The owner proposes changes in batches, so this is the shape that worked.

**1. Research, in parallel, read only.** One agent per question, briefed with the
files and the specific question. They report findings with `file:line` and quoted
code. They do not edit. This is where the file reading happens, so the
implementing agent starts knowing rather than guessing.

**2. Orchestrator reviews, then one agent implements per file.** The owner
reviews every diff, so do not batch unrelated changes into one commit. Never put
two agents on one file.

**3. One verifier, briefed on what to check.** Tell it the claim being tested and
what evidence counts. The failure mode in this repo is inferring instead of
checking: several confident conclusions here have been wrong, and one real bug
went unnoticed for a long time. A verifier that only reads the diff and agrees is
worse than none.

### What counts as verification

A screenshot, a computed style, a test that fails before the change and passes
after, or a command with its output quoted. Reading the CSS and reasoning about
the cascade is analysis, not verification, and should be labelled as such.

Auth-gated pages are the hard case. See the note below on `ADMIN_BYPASS`.

---

## Verifying pages that need a session

`/me`, `/me/shop` and `/admin/*` all redirect to sign-in, so they cannot be
screenshotted by following a link. `lib/bypass.ts` exposes `ADMIN_BYPASS`, which
opens admin pages without a login when `NODE_ENV !== production`.

Read the entries below before starting a bypass server: there is a real risk of a
second `next dev` corrupting the shared `.next` directory for the server already
running on port 3000, and of an Auth.js redirect loop if `AUTH_URL` disagrees with
the port.

---

## `cn` is not imported in AdminProjectsClient

`app/(admin)/admin/projects/AdminProjectsClient.tsx:293` uses `cn` and does not
import it. `tsc` reports `TS2304: Cannot find name 'cn'`.

Flagged to the admin restyle agent because it is mid-edit on that file. If you hit
this from outside, it is already being handled.

---

## `lib/order-batches.ts` SQL: fixed, and there is now a test

The three broken statements are fixed. `scopeFragment` takes the qualified
column as a `Prisma.raw` argument typed as a union of the three legal
spellings, so the qualification is inside the expression. All four queries were
rendered with `Prisma.sql` and run against the dev database in a `READ ONLY`
transaction: three failed `42601 syntax error at or near "ON"` before, all four
parse and return correctly filtered rows now. `lib/order-batches.test.ts` asserts
on the rendered statement (paren balance, no orphan `ON`, the exact qualified
predicate) as well as on behaviour, and I confirmed it fails when the old
fragment is reinstated.

### Still worth someone's attention: a batch has no org of its own

`OrderBatch` has no `orgId`, so a batch can hold orders from two orgs at once.
The tools scope on the joined orders instead, which is sound but has two odd
consequences: `listPassportBatches` shows a mixed batch to both orgs with an
`orderCount` that differs per viewer, and `passportOrdersInBatch` means a
scoped admin's bulk state change touches only their own org's orders in a mixed
batch. Neither leaks anything. Giving `OrderBatch` an `orgId` would fix the
cosmetic half and forbid a superadmin batching across orgs, which is a
migration plus a policy call. `docs/FINDINGS.md` is the right place for it.

---

## The credit ceiling is now 2,000 hours, and over-ceiling pays nothing

`MAX_REVIEWABLE_HOURS` was `100_000`, which is 1,000,000 credits and bounded
nothing. It is now `2_000`, so the most one award can be is 20,000 credits, and
`creditsForHours` returns 0 rather than clamping for a figure above it. The
reason it does not throw is the reason the clamp existed at all: the call is
inside the Ari webhook transaction, so a throw rolls back the delivery receipt
and Ari retries forever. Zero commits the receipt and is visible as
`creditsAwarded: 0` on an accepted submission.

**For whoever owns `app/api/webhooks/ari/route.ts`:** the function is pure and
the call site is unchanged, so nothing is broken, but there is no log line when
the ceiling is hit. `const credits = creditsForHours(creditedHours);` is the
line, and a zero award is currently only discoverable by a human going looking
for one. One `if (creditedHours !== null && creditedHours > MAX_REVIEWABLE_HOURS)`
logged before the transaction would close that. Reasoning is `DECISIONS.md`
D1.24.

**`docs/FINDINGS.md` is now stale and I could not edit it.** Sections 1 and 4
are both the credit-ceiling finding, written against the old clamp, and both
need marking fixed. `MAX_REVIEWABLE_HOURS` is at `lib/constants.ts:162` if a
line reference needs correcting.

---

## `lib/html-escape.ts` is deleted, do not re-add it

`escHtml` had no callers. `lib/services/email.service.ts` has its own local
`esc` and every template interpolates through that. Two identical escaping
helpers is a trap: the next person uses the exported one and the day they drift
the wrong one is in a template. `docs/ARCHITECTURE.md` has the note.

---

## Staging is shared, so a staged file can land in someone else's commit

The four fixes above (the batch SQL, the credit ceiling, the `html-escape.ts`
deletion, and both new test files) are in `2c944a0`, which is titled
`docs: record that /me fetches Hackatime stats and renders nothing`. I staged
my nine files by explicit path and checked `git diff --cached --name-only`, then
another agent ran `git commit` before I did and took the whole index with it.

The content is all there and correct. The message is not. If you are reading
`git log` looking for the batch-query fix, it is in that commit and not in a
commit of its own.

The protocol file says never `git add -A`, and that is right, but it does not
cover this: the index is one per working tree, so a correctly staged change is
still a hostage to whoever commits next. The only reliable defences are
committing immediately after staging, and reading `git show --stat` after any
commit you did not make.

---

## `/me` fetches a maker's Hackatime stats and renders nothing

`attachHackatimeStats` (`app/(site)/me/projectData.ts:72`) makes a live Hackatime
API call for every project on every `/me` load, and sets `hackatimeHours` and
`topLanguage` on each card.

`ProjectCard.tsx` mentions `hackatimeHours` exactly once, at line 37, in its props
type. `topLanguage` appears zero times outside the data layer. So the fetch happens
and neither value is ever shown to a maker.

Two things follow, and whoever owns `app/(site)/me/` should decide which:

1. **Render them.** This is what makers ask about most, and it is not
   hypothetical. In `#third-space-help` ts `1789955204.419869` a maker wrote "YO my
   friend has 10.7 hrs on hackatime but its not updating on the thirdspace
   WEBSITE!!". We make the same call and show nothing.
2. **Or stop fetching them.** An unused network call per project per page load is
   latency and rate-limit budget spent on nothing.

**The trap if you render it:** `projectData.ts:103` does
`Math.floor(total / 3600)`, which discards the minutes, so 8.7 hours renders as
"8". That is the exact shape of the complaint above: a maker with 10.7 hours seeing
a smaller integer and concluding the site is broken. Render hours *and* minutes, or
you recreate the bug you are fixing.

### Also worth doing while you are in there

- **Preflight the submit check.** `submitProjectAction` already computes a precise
  missing-fields list, but only surfaces it after the maker tears the stub and
  confirms. Show the same list on the card, before they commit. Keep it advisory:
  do not reuse `checkCodeUrlPublic`'s network verdict as a hard block.
- **`/me/journal` is unreachable.** A whole-tree grep returns three hits, all
  `revalidatePath` writes. Nothing links to it, and its functionality is duplicated
  inside the reachable card dialog. Either put it in the tab bar or delete it.
- **How long a submission has been waiting.** `createdAt` is already on the
  submission, so this is free. Print the age, not an estimate. The failure mode is
  an age with no estimate, which reads as "this has been too long" after a week.

Full ranking in `docs/ROADMAP.md`.

---

## Admin order READS are not org-scoped. Fix this one.

`app/(admin)/admin/orders/page.tsx:12` does `prisma.passportOrder.findMany` with
**no `where` clause at all**. `app/(admin)/admin/orders/[id]/page.tsx:87` does a
bare `findUnique`.

Every *write* is scoped: `requireOrderAccess` at
`app/(admin)/admin/orders/[id]/actions.ts:18` refuses unless the caller is
SUPERADMIN or an `OrgMember` of that order's org, and all three actions call it.

So an ADMIN sees every order in every org: recipient email, free-text notes,
courier tracking numbers and the full event feed. The PII tier was tightened, so
this is no longer a legal-name disclosure, but it is still a cross-programme
recipient list.

This is the most severe finding in `docs/SECURITY-AUDIT-2.md` and it is one
`where` clause on three queries. `orgScopeFor` already exists in `lib/org.ts` for
exactly this and the batch tools use it.

Whoever owns `app/(admin)/**`: this is worth doing before anything cosmetic.

---

## A finding I checked and am closing

`docs/SECURITY-AUDIT-2.md` rates "a `/recipient/<token>` holder can redirect the
order's email" as Medium. I traced it and it is much narrower than that.

`validateToken` (`app/actions/recipient.ts:50`) already refuses unless
`order.currentState === "AWAITING_RECIPIENT_DETAILS"`, so the address can only
change in the window before the recipient has submitted anything, and the token
was itself delivered to that address.

Still worth knowing that a token holder can change it during that window. The
proportionate close is to notify the previous address on change. Do not restructure
the flow: it ships physical passports.

---

## `--color-pix-ink`: one real bug, already fixed

`app/globals.css:234` is `--color-pix-ink: #fffbf1`, cream. It is used as a text
colour on the dark half of the pixel theme and as a paper colour on the cream
half. Those are mutually exclusive on one element.

At `HEAD`, `JournalEntryRow.tsx:159` put `bg-pix-ink` on an anchor with
`text-pix-ink` inside it at line 175, which measures **1.00:1**. The timelapse
title rendered as nothing. **That is now fixed**: the anchor is
`bg-govuk-grey-1` with `text-govuk-black`, 17.52:1.

Do not go looking for that one. The token itself still needs splitting into a text
token and a surface token, because the next person to use it will hit the same
trap. I own `globals.css` and will do it.

Remaining users, all currently correct or harmless:

- `journal/page.tsx:105` uses `text-pix-ink` on `bg-pix-void`. Correct, 20.32:1.
- `MeTabs.tsx:171` and `WelcomeForm.tsx:47` use it as a border only.
- `ProjectCard.tsx:295` uses it as a border at 15% alpha.

The live problem next door is `text-pix-lilac` at `ProjectCard.tsx:431`, 1.61:1 on
white. That one is real and sits in the /me agent's area.

An earlier version of `docs/DESIGN.md` claimed `--color-pix-ink` already resolved to
`--govuk-black`. It never did. That claim was made without reading the file, and
the table's whole audit of the token rested on it. The table now has separate
"intent" and "actual" columns.

---

## Three focus rings are missing their black edge

`.jrnl-lapse-card` and `.jrnl-submit` in `app/(site)/me/boarding-pass.css`, and
one rule in `app/(admin)/components/DataTable.tsx`. Yellow on white is 1.35:1, so
the ring is `3px solid var(--govuk-focus)` **plus** `0 0 0 2px var(--govuk-black)`.
The yellow alone is not an indicator.

---

## The Unified push now writes a real date range per Hackatime project

Committed as `feat(unified): write a real date range per Hackatime project`.
`docs/ARI-AND-PUSH.md` has the reasoning under the push section; the short
version is that `Justification - Hackatime Project Name(s) + Date Range(s)`
now carries `name 7/20/2026-7/22/2026` per project, from
`GET /api/v1/users/<uid>/projects/details` with explicit `start` and `end`,
using the maker's own token.

**`lib/unified-push.test.ts` needed fixtures, and anyone touching that file
should know why.** It mocked `@/lib/prisma` with a `submission` model only.
It now also mocks `user` and `account`, because `pushFinalSubmission` calls
`getLinkedAccount` to get the token, and it sets `PII_ENCRYPTION_KEY` in the
file because the token it hands back is a real AES-GCM envelope. Its fetch stub
answers `hackatime.hackclub.com` with a projects payload and `api.github.com`
with `githubStatus`, both resettable per test.

**Do not `mock.module("@/lib/hackatime")` from that file.** I tried it first
and it broke 20 tests in `lib/hackatime.test.ts`, because `mock.module` is
process-global in Bun. Same trap as the three suites `docs/TOOLING.md` lists.
Drive the real module through the fetch stub instead.

**Anyone who stubs `globalThis.fetch` for the push now has to answer the
Hackatime endpoint.** A stub that answers every non-Airtable host with `{}` gets
a "no projects array" refusal from the new code, which reads like a Hackatime
outage rather than a missing fixture.

---

## Do not use `git checkout --`

Two agents have reached for it today. It restores from `HEAD`, and `HEAD` is not
what was in the working tree a minute ago, so it destroys other people's in-flight
work. If you break a file, fix it. If you cannot, write the correct content in
your report and leave the file alone.

`git stash` is the same mistake with more surface area: the working tree holds
every agent's edits at once, so a stash sweeps up all of them.

---

## Every credit movement now writes an audit row with its amount

`CREDITS_SPENT`, `CREDITS_AWARDED`, `CREDITS_REFUNDED` and `CREDITS_REVERSED`
are new `SCREAMING_SNAKE` actions in `AuditLog`. All four carry a **signed**
`amount` in `afterValue`, plus `balanceBefore` and `balanceAfter`, so a maker's
balance can be reconciled by summing the column instead of reading the action
name. Debits are negative.

The audit write goes **inside the same transaction** as the balance change in
every case, using `auditLog` with the transaction client and never
`auditLogSafe`. So an audit insert that fails now rolls back the purchase,
refund or award. That is deliberate, and `docs/CREDIT-FLOW.md` has the
reasoning and the risk.

**Signatures changed, so callers outside my area may need updating:**

- `refundOrder(orderId)` is now `refundOrder(orderId, actor: CreditActor)` and
  returns `{ creditsRefunded: number }`. `refundOrders` was updated. If you
  call it directly you must pass an actor, or the refund is attributed to
  nobody.
- `RefundResult` gained a required `creditsRefunded: Record<string, number>`.
  `app/(admin)/admin/shop/fulfillment` may want it for the refund toast.
- `AddCreditsInput` and `SpendCreditsInput` gained optional `actor`, and
  `SpendCreditsInput` gained `itemId` / `itemName` / `quantity` so the audit row
  can name what was bought. All optional, so existing calls still compile.
- `reverseSubmissionCredits(tx, submission)` gained a third optional `actor`
  param defaulting to `{ id: "ari", actorType: "SYSTEM" }`.

`CREDITS_ADJUSTED` was already correct and I left it alone. `app/actions/admin.ts`
is outside my area, so it keeps carrying `amount` but no `balanceBefore` /
`balanceAfter`. Documented as a hole rather than closed, because closing it means
editing a file another agent owns.

Tests are `tests/credits-audit.test.ts`, which spawns
`tests/fixtures/credits-audit.ts` in a child process so the mocks cannot leak
(the `mock.module` trap). It asserts on the arguments passed to the audit
helper, and separately asserts the transaction boundary by making the audit
write fail and checking the balance rolled back too.

I verified the boundary tests actually bite by moving an `auditLog` call outside
its transaction and swapping one for `auditLogSafe`. Both failed as intended
before I put the code back.

Full reasoning, the reconciliation walkthrough and the known holes are in
`docs/CREDIT-FLOW.md`.

---

## `/me` is restyled. The cream ticket is gone; the dialogs are not

`app/(site)/me/**` is committed as `refactor(me): the ticket is a GOV.UK card now`.

What changed, for whoever picks up the next piece:

- `boarding-pass.css` is entirely on `--govuk-*`. The `--ticket-paper`,
  `--ticket-text` and `--ticket-muted` custom properties are deleted. The
  perforation (`mask` on `.boarding-main`), the barcode rules and the paper
  gradient on the stub are gone. The stub is now a grey-1 column with a
  solid `--govuk-grey-4` seam instead of a dashed one.
- **`PixelButton` is deleted.** It had six callers, all under `/me`, and all six
  now use the shadcn `Button`. `lib/pixel/dither.ts` is now unreferenced. That is
  step 4 of the removal order in `docs/FLOWS.md`, and the step before it
  (`GliderHero`, `MeBackdrop`, `DitherBand`) has not happened yet, so `dither.ts`
  is currently dead rather than deleted.
- The 40px bottom padding `/me` was getting from `GliderHero`'s inline
  `paddingBottom` now comes from `layout.tsx`'s className, so retiring the
  treatment will not silently cost it.

### What I could not restyle, because it is in globals.css

**Every `/me` dialog is still cream.** `.gl-modal--journal`, `.gl-modal--ticket`
and the whole `.jrnl-*` family are declared in `app/globals.css` between lines
1559 and 3424, not in my directory. The receipt sheet is `#fffbf1` and about
sixty rules print ink on it. A maker opening New project, Edit, Submit or
Messages still lands on cream paper, which is most of what remains of the
boarding-pass look.

That is the single biggest thing left in `/me` and it needs `globals.css`. The
rules to move are the `.gl-modal--journal` block at 1578, the
`.gl-modal.gl-modal--ticket` block at 1690, and the `/* Journal sheet */` section
at 3005. Two of them are in the list of failures in `docs/CONTRAST.md` (failure
13, the translucent ink between 0.40 and 0.55 alpha) so the move fixes real
measured defects at the same time.

**One focus ring I fixed from outside the file.** `.jrnl-lapse-card:focus-visible`
and `.jrnl-lapse-more:focus-visible` at `globals.css:3335` take the yellow with
no black edge. Rather than edit that file I declared the same pair scoped one
level deeper, `.jrnl-lapse-panel .jrnl-lapse-card:focus-visible`, in
`boarding-pass.css`. It wins on specificity and needs no `!important`, but it is a
workaround: when `globals.css:3335` gets the edge, my rule should be deleted.
`.jrnl-submit` at 3389 is the other half of that finding and has no TSX consumer
at all, so it can just be deleted.

### `text-pix-lilac` at 1.61:1 is gone

`ProjectCard.tsx:431`, called out in the notes above, is now `text-govuk-blue` on
white at 5.17:1. `ProjectForm.tsx` had the same class on a Link Hackatime anchor,
also now `--govuk-blue`. `InlineImageButton.tsx` had it on the non-ghost variant,
now `--govuk-blue` too.

### Thirteen `text-pix-magenta` uses: all gone from `/me`

Every one is `--govuk-red` now, or `--govuk-black` on a grey-1 panel where the
red would only be a border. `ImageUpload.tsx:73` was the `bg-pix-magenta` behind
a white glyph; that fill is `--govuk-black`, so the glyph is 19.59:1 rather than
3.43:1.

### Behavioural findings, reported and not fixed

- **`/me` still fetches Hackatime hours and renders nothing.** Already in the
  notes above, still true, `hackatimeHours` and `topLanguage` have no render site.
- **`/me/journal` is still unreachable**, still no link to it.
- **`projectData.ts:103` floors hours to whole numbers**, so the trap the notes
  describe is still armed if anyone renders the field.

---

## `docs/FLOWS.md` needs a rewrite in three places, and one line is wrong now

I was told to read it in full and report anything wrong. Three sections describe
things this change removed:

1. **"The ticket visual language"** (the `--ticket-*` table) is now false. Those
   three custom properties do not exist. The section is also the place to record
   that the paper metaphor is retired rather than repaired, which is the
   decision, so it should be rewritten rather than deleted.
2. **"The submit control is the tearable stub"** still holds, but the accessible
   name changed from "Cut the ticket to submit" to the same string, while the
   `title` attribute now says "drag down the seam" because the seam is solid
   rather than dotted. The stub's caption is "Submit for review", and the
   "Embassy" label above it is gone.
3. **`docs/FLOWS.md` says `.jrnl-lapse-card` and `.jrnl-submit` live in
   `boarding-pass.css`.** They have never been in that file. Both are in
   `app/globals.css`, at 3335 and 3389. Worth correcting before someone goes
   looking in the wrong file.

The seam finding is the one that is actually wrong rather than stale.

---

## Decisions the owner has made, that agents must not relitigate

### The shop currency is called stamps

Stated by the owner on 2026-10-06. The codebase currently says "credits"
everywhere: `creditsSpent` on ShopOrder, `CreditTransaction`, `lib/services/credits.service.ts`,
and the word in the shop UI.

Scope, confirmed with the owner rather than assumed:

- **Maker-facing shop only.** `app/(site)/me/shop/**` says stamps. The admin console,
  the fulfilment queue, the emails and the database keep saying credits.
- **1 stamp = 1 credit.** A rename, not a revaluation. Balances and prices do not move,
  so no maker's existing balance changes value and nothing needs reconciling.
- Do not migrate the schema. `creditsSpent` and `CreditTransaction` stay as they are.
  The word and the column name are allowed to disagree, and that is the deliberate
  trade: a schema migration on a live database to change a noun is not worth it.
- `getBalance` and the shop service are not renamed. Only the strings a maker reads.

The eight maker-facing strings to change are all in `app/(site)/me/shop/`:

```
page.tsx:57    "Your credits are ready to spend here."
page.tsx:133   "Spend your credits on real things."
page.tsx:137   {balance} credits
page.tsx:191   {item.price} credits
BuyItemForm.tsx:83   Buy for {total} credits
BuyItemForm.tsx:96   You need {n} more credit(s).
```

Watch the plural. "1 stamp", "2 stamps". The existing code already pluralises the
"more credit(s)" line, so carry that through rather than making everything "stamps".

`app/(site)/me/page.tsx`, `MessageEnvelope.tsx` and `ProjectCard.test.tsx` also say
"credits". They are maker-facing but OUT OF SCOPE. Leave them.

### The Shop heading is set in Zarathustra

Stated by the owner on 2026-10-06, in the same breath as the shop rework. The pattern
already exists: `.font-hc` is Zarathustra, `app/layout.tsx` loads
`zarathustra.otf` as `--font-zarathustra`, and the landing page already sets its
`Embassy` h1 in it.

`app/(site)/me/shop/page.tsx` h1 currently reads:

```
<h1 className="text-3xl font-bold leading-tight text-govuk-black sm:text-4xl">
  Shop
</h1>
```

It should carry `font-hc`, matching the landing page. Note that `font-bold` goes. The
landing page does not bold its Zarathustra, because it is a display face and the
browser synthesised bold on it looks wrong. Keep the existing responsive sizes, this is
a page heading and not a hero, so `text-3xl sm:text-4xl` is right.

Open question the owner has not answered: whether the item names inside the shop cards
should also be Zarathustra. Do not assume. Ask before changing card typography, because
the card rework is landing at the same time and churning it twice wastes the work.

The earlier footer's "made with" fix is the precedent worth knowing about. The word
carried `font-hc` all along and still was not in Zarathustra, because a rule in
`app/(site)/landing/rework.css` was overriding it back to the inherited sans:

```
.ft-madewith .font-hc { font-family: inherit; }
```

If the Shop heading comes out in the wrong face, look for a competing rule before
assuming the class is missing. `rework.css` is loaded for the whole site area from
`app/(site)/layout.tsx`, so anything it declares can reach the shop.

### Shop item presentation, second pass

Owner instruction, 2026-10-06. Queued behind the in-flight shop rework agent, which
owns the same directory. Apply once that lands.

**Nothing in the repo says BITES.** The price label today is the word "credits".
Whoever wrote the brief was looking at a mockup or misremembering. The end state is the
same either way, and it matches the stamps decision above: the badge reads STAMPS.
Prices are not to change, only the label. Do not touch `item.price`, the balance, or
anything in the database.

**No reference image arrived with the instruction.** Only the written spec exists. Build
from the spec below. If the owner still has the image, ask for it rather than guessing at
what it showed.

The spec, in full:

- A clean product grid. No card, no border, no box around any individual item.
- Each item is a centred grayscale product image or cutout.
- The image carries a soft white sticker-like outline or glow, so the product reads as a
  cut-out sticker on whatever ground the page has.
- Product name centred directly underneath the image.
- A small black rectangular price badge underneath the name.
- The badge uses white uppercase text.
- Generous, consistent spacing between items.
- The image, then name, then price hierarchy is identical for every item.

Points an implementer should decide and justify rather than guess:

- Grayscale: a CSS filter is the cheap route and is reversible. Check whether the source
  images are already grayscale in `public/` before applying a filter that would flatten
  something that has detail worth keeping.
- The "sticker" outline is the fiddly part. A `drop-shadow` filter chain on the image
  gives a white halo that follows the alpha of a cutout, which is what a sticker edge
  actually is. A `box-shadow` or a border does not, because it follows the rectangle.
  Prefer the filter. Note that `drop-shadow` needs headroom around the image or the glow
  clips, so the image needs padding or the grid needs gap.
- "Generous spacing" needs a rhythm, not a guess. Pick one gap scale and use it for the
  image-to-name gap, the name-to-badge gap and the item-to-item gap, and say what you
  picked.
- Contrast: white uppercase on the black badge is fine. The badge must not be the only
  thing carrying the price, so keep the price readable if the badge is ever removed. Do
  not rely on the badge alone.
- Do not reintroduce a container. If the layout needs a wrapper for the click target, it
  must be invisible, and that is worth stating in the code's shape rather than assumed.

---

## The recipient-PII scrub has never run. One stray `)` in the retention CTE

`lib/services/retention.ts` had **one closing paren too many** in the scrub
statement. `WITH eligible AS MATERIALIZED (` was closed on its own line and then
closed *again* on the next one, at `), orders AS (`. Postgres rejected the whole
statement with `42601 syntax error at or near ")"`.

Consequences, all verified rather than reasoned about:

- `runRetentionPurge()` throws on the scrub, which is the **first** thing it
  does, before the `AuditLog` and `EmailDelivery` purges. So the weekly
  `retention.yml` job purged nothing at all, ever, and the recipient PII control
  in `docs/OPS.md` and `docs/ARCHITECTURE.md` has never been exercised.
- Nothing in CI caught it, because the only test that runs real SQL against a
  real database is `tests/security-database.integration.ts`, and **nothing
  references that file**. Not `package.json`, not `ci.yml`, no workflow. It
  also asserts `DATABASE_URL` must point at `/audit` with
  `ALLOW_DISPOSABLE_DB_RESET=embassy-audit-postgres`, so it can only ever run
  against a throwaway database someone has to build by hand.
- The unit tests mocked prisma and asserted on substrings of the statement, so
  balanced or not, they were happy.

Fixed, and pinned by rendering the statement through `Prisma.sql` and asserting
it parses: `lib/services/retention.test.ts`, the test named "the scrub statement
is syntactically whole". I confirmed it fails when the extra paren goes back in.
`assertParses` is the same shape as the one in `lib/order-batches.test.ts`, which
exists because that file's SQL was also generated and never run.

I verified the fixed statement on the dev database inside a transaction that was
rolled back: it parses, it returns 1 for a DELIVERED order full of PII, it
scrubs that order's order row and recipient row and preserves `updatedAt`, it
leaves a SHIPPING order's `recipientName` alone, a second run returns 0, and no
probe rows survived the rollback.

**Whoever owns CI:** the real problem is the gap, not this one instance. A raw
statement that runs unattended on a schedule should either have a database-backed
test that actually runs, or the raw SQL should be impossible to write. The
existing integration file is the right idea and it is switched off.

### Also in that file, same class of bug

`LIMIT 1000` was a literal copy of `RETENTION_PURGE_BATCH`. It is a bound
parameter now.

### Not mine to fix, please someone pick these up

`lib/services/shop.service.ts` has a **third** copy of the terminal-state list:
`currentState: { notIn: ["DELIVERED", "CANCELLED", "ERROR"] }` when a refunded
passport shop order cancels its linked `PassportOrder`. Same three states as
`retention.ts`'s `SCRUB_STATES`, same drift risk, different file. `SCRUB_STATES`
is exported now, so that one can import it. It is a slightly different concept
though, because the shop one is about not clobbering a finished order rather than
about PII, so read it before you merge the two.

`docs/LIB-SUBDIRS.md` says `SCRUB_STATES` is written twice as string literals and
"there is no test that would catch a drift". Both halves of that are now false.
It also calls `retention.ts` "the only code in the repo that deletes things
permanently", which is not right: `lib/hackatime.ts` and `lib/lapse.ts` delete
`Account` rows on provider disconnect and `raffle.service.ts` discards
unpublished draws.
