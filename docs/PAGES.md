# Pages

Every route outside `/me`, what it is for, and the rules a future engineer would
otherwise have to reverse-engineer. `/me` is the maker's own app and has its own
surface; this file covers the landing page, the shop's admin side, the admin
panel, the organizer dashboard, the auth pages, the org pages, the content
components and the layouts and error boundaries they hang off.

Source carries no comments (see `CODE_STYLE.md`). What used to be worth knowing
about a page is here.

## The map

| Route | What it is |
| --- | --- |
| `/` | Landing. Hero, process, shop, past prizes, FAQ, footer |
| `/me` | The maker's app. Not covered here |
| `/track/[token]` | Public order tracking, reached from the magic-link email. No session |
| `/recipient/[token]` | The recipient's own detail form. No session, magic-link token is the credential |
| `/welcome` | One question: how did you find Embassy. Asked once, then never again. Answered alongside a four-step guide (project, journal, ship, rejection) that links out and records nothing |
| `/logout` | Sign-out confirmation page |
| `/auth/popup-close` | OAuth popup's closing tab. Posts the destination to the opener |
| `/not-found` | Global 404 |
| `/submit` | Redirect stub to `/me` |
| `/vote` | Redirect stub to `/` |
| `/dashboard` | Organizer console |
| `/admin` | Admin panel, ten screens deep |

Two route groups shape everything below. `(site)` is the public site plus
welcome, logout, track and recipient. It renders the site header, the site
footer and `PassportLogoIntro`. `(admin)` and `(dashboard)` each carry their own
sidebar chrome and deliberately do not use the site header; `SiteHeaderGate`
suppresses it for those prefixes and for `/` (the landing hero owns its own
nav).

## Server component or client, and why it decides what leaks

This is the single most consequential thing to know about any page here.

In the App Router, anything a server component passes to a client component is
serialised into the RSC payload and shipped to the browser in the HTML response.
Masking a field at render time does not un-send it. If a page hands a row to a
client table, the legal name is already in the response whether or not the
table ever paints it.

The rule the codebase follows, and the reason it exists:

> Redaction happens in the Prisma `select`, not in the render.

Every page that shows people does this. `admin/users/page.tsx` selects
`name: canViewPII`, `admin/organizers/page.tsx` does the same, the orders list
does it for `recipientName`, `dashboard/page.tsx` does it for both `User.name`
and `recipientName`. Prisma omits a column selected as `false` entirely, which
makes the result type a union where the field is absent on the non-PII branch,
so the code normalises it to `null` once and the render below reads ordinary
nullable data. `null` therefore means "withheld because this caller is not a
superadmin", never "never set". Do not widen a select without re-checking who
sees the result.

`recipientName` is a scalar column on `PassportOrder`, not a relation, so an
`include` cannot withhold it. The orders detail page and the batches page
redact on the way to the view instead, using `redactForRole`.

There is a second-order rule hiding in that one: use `select`, not `include`.
`include` pulls every column, which on `PassportOrder` means the recipient
magic-link token (`recipientToken`, AES-GCM ciphertext) *and* its lookup key
(`recipientTokenHash`). Several pages carry a note about having replaced an
`include` with an explicit `select` for exactly this reason. `admin/users/[id]`
was the worst of them: a bare `include` fetched first name, last name, birth
date, all six address columns, verification status and both encrypted provider
tokens for any admin who guessed a cuid, and none of it was rendered.

## The admin panel

### Two tiers, plus an org scope

The app has four global roles, ranked: `PARTICIPANT` < `ORGANIZER` < `ADMIN` <
`SUPERADMIN` (`ROLE_RANK` in `lib/org.ts`). The admin panel is entered at
`ADMIN`. Within it there is a second, orthogonal boundary:

- **ADMIN** runs the programme. Email, role, Slack/HCA/Hackatime ids, credits,
  timestamps, order state, notes.
- **SUPERADMIN** may read personal identity data: legal names, dates of birth,
  home addresses, recipient photos, emergency contacts. `hasPIIAccess(role)` is
  exactly `hasRole(role, "SUPERADMIN")` and nothing looser.

That narrower tier is the point. An admin account, or a compromised one, cannot
read the identity of the makers it administers. `REDACTED` is the placeholder
string a withheld field renders as.

The tier is also a type. `hasPIIAccess` returns a `PIIAccess`, a branded boolean,
and `redactForRole` will not take a plain `boolean`. Passing
`hasRole(role, "ADMIN")` where the PII tier belongs is a compile error, which is
the mistake this repo shipped twice before the brand existed. See `lib/org.ts` and
`docs/FINDINGS.md` item 11.

A third constraint cuts across both: **org membership**. An ADMIN who is a
member of org A sees org A's orders. `requireOrderAccess` in
`app/(admin)/admin/orders/[id]/actions.ts` enforces this per order, and
`orgScopeFor` in `app/actions/passport-batches.ts` is the same rule turned
inside out for the batch tools, because a batch can span many orgs and so the
question becomes "which orgs may this actor touch". SUPERADMIN and the local
auth-bypass identity are exempt from all of it, so one ops team can ship for
every org. An admin with no memberships gets `[]`, which matches nothing.

`OrgMember` rows and `User.role` are independent, so anything checking
membership also checks the role. A demoted organizer keeps their `OrgMember`
row, and without the role check they would keep minting passports.

### Where the boundary is enforced

Page-level, in `lib/guards.ts`:

- `requireAdminPage()` for all 18 pages under `app/(admin)/admin/**` except two
- `requireSuperadminPage()` for `/admin/roles` and `/admin/activity`

It redirects to `/me`, not to `/admin`. Redirecting to `/admin` was the old
behaviour and it produced a `307 -> /admin -> /admin` loop, because `/admin` is
itself guarded. The destination is a page every signed-in role can load.

The layout's role check is not a boundary. Next.js is explicit that a layout
that hides or swaps something does not stop the page running or its props
appearing in the RSC payload, and two pages proved it: `admin/page.tsx`
discarded the result of `getCurrentUserWithRole()` without testing it, and
`admin/raffle/page.tsx` had no check at all. Both ran their queries and shipped
their props to any signed-in participant. Hence the helpers, and hence the
instruction: guard in the page, next to the data access.

Action-level, independently of the page. Every server action re-checks with
`getCurrentUserWithRole()` and `hasRole`. A page guard is not an action guard.
The tier splits there too:

| Operation | Tier |
| --- | --- |
| Create/edit orders, move state, edit organizers, toggle shop items | ADMIN |
| Change a recipient's legal name, cancel an order, refund, delete a shop item, adjust a role, read the audit trail, read PII | SUPERADMIN |

The name rule is worth stating precisely because it is easy to get backwards.
In `updateOrderDetailsAction`, a superadmin must supply a usable name (it is
what gets printed on the passport). Everyone else keeps whatever is stored,
including `null`, so editing an email or a note never depends on a field this
caller cannot see. A submitted name from a non-superadmin is refused outright
rather than quietly dropped, so a stale or crafted form cannot write one. That
is also why the zod length floor moved out of the schema: an absent name means
"leave the stored one alone", not "invalid".

The recipient magic-link token is treated as PII, not as an ordinary admin
field. It is a bearer credential for the recipient's address, date of birth,
emergency contact and photo, so opening `/recipient/<token>` discloses all of
them. Handing it to an ADMIN would route around the whole tier. Decryption is
gated on `hasPIIAccess`.

### The screens

| Route | For | Gate |
| --- | --- | --- |
| `/admin` | Counts and recent orders | ADMIN |
| `/admin/orders` | Passport orders list | ADMIN |
| `/admin/orders/[id]` | One order, and its detail forms | ADMIN |
| `/admin/orders/[id]/edit` | Recipient name, email, note | ADMIN, PII-gated |
| `/admin/orders/[id]/state` | Order state transitions | ADMIN, cancel is SUPERADMIN |
| `/admin/batches` | Mass state changes and recipient email export | ADMIN, org-scoped |
| `/admin/projects` | Every project, newest first | ADMIN |
| `/admin/projects/[id]` | One project: flag, status override, double-dip recheck, retry push | ADMIN |
| `/admin/shop` | Shop item admin | ADMIN, delete is SUPERADMIN |
| `/admin/shop/fulfillment` | The pick-and-pack queue | ADMIN, org-scoped, PII-gated |
| `/admin/users` | Users and roles | ADMIN |
| `/admin/users/[id]` | One user: credits, role, orders, double-dip | ADMIN |
| `/admin/organizers` | Orgs and their organizers | ADMIN |
| `/admin/ysws`, `/admin/ysws/[id]` | Young Makers programmes | ADMIN |
| `/admin/raffle` | Streak raffle draw | ADMIN |
| `/admin/activity` | The audit log | SUPERADMIN |
| `/admin/roles` | Kept alive as a forward. Roles live per-user now | SUPERADMIN |
| `/admin/create-order` | Create a passport order by hand | ADMIN |
| `/admin/register-organizer` | Create an org and its organizer | ADMIN |

Two structural choices that would otherwise look arbitrary:

**Batches is its own page, not a panel on `/admin/orders`.** Mass state changes
and recipient exports are a run, not a browse. Both halves are org-scoped, not
just the name column.

**The fulfillment queue does not use the shared `DataTable`.** It is built
inline because it needs row activation (a drawer), keyboard traversal,
shift-click ranges, a sticky header and pinned edge columns. Doing that through
`DataTable` would have turned that component into a configuration surface nobody
could read. Every other admin page still uses `DataTable` unchanged.

**`/admin/activity` selects nine columns explicitly.** Without that, all 500 rows
carried `beforeValue` and `afterValue` JSON blobs across the wire and into
hydration. Only the nine mapped fields are ever rendered.

**`/admin/batches` is org-scoped on the read as well as the write.** The CSV
export was already org-scoped, so the write path was careful and the read path
was not, which is the worst ordering. An ADMIN who ran one org saw every other
org's recipient emails on the page.

**`/admin` carries the attention panel.** A card between the counters and the
recent-orders table that answers what needs a human right now, which until then
was only visible as raw JSON on `/admin/activity`, a SUPERADMIN page. Detection
is a pure function over plain data with no database access, the queries are a
separate module, and two of the eight checks are withheld from an ADMIN because
their source is the audit log. `docs/ADMIN-ATTENTION.md` has the ranking, the
checks that were left out, and the PII reasoning.

## The shop

The maker-facing shop is `/me/shop`. The admin side is `/admin/shop` (catalogue)
and `/admin/shop/fulfillment` (the queue that posts prizes).

**Credits.** The balance is `User.creditsBalance`, a denormalised integer.
Nothing changes it except `spendCredits` and `adjustCredits` in
`lib/services/credits.service.ts`, and both write a `CreditTransaction` ledger
row in the same transaction. `adjustCreditsAction` puts the balance move, the
ledger row and the audit row in one transaction on purpose: as three separate
commits, a failure after the balance moved returned a 500 for an adjustment
that had already been applied, and since the action is not idempotent the
admin's retry applied it twice. Adjustments are capped at
`MAX_CREDIT_ADJUSTMENT`, cannot be zero, and require a note of 2 to 200
characters that lands in the credit history.

**What a purchase does.** `buyItemInTx`, inside one transaction:

1. Takes a per-user Postgres advisory lock (`lockUserPurchases`), so two
   concurrent buys from one maker cannot both pass the balance check.
2. Rejects a non-positive or non-integer quantity.
3. Reads the item and refuses it if it is missing or inactive.
4. Checks stock, if the item is finite (`stock` is `-1` for infinite).
5. Checks the balance against `price × quantity`.
6. Checks `maxPerUser`, aggregating the maker's non-cancelled orders.
7. Creates a `ShopOrder` with `status: "PENDING"` and `creditsSpent` recorded.
8. Calls `spendCredits` if the total is above zero.
9. Decrements stock with a conditional `updateMany` guarded on `stock >= quantity`,
   so the count reaching zero rolls the whole thing back.

The advisory lock is step one, before any read, on purpose. It is the reason a
double-click cannot double-spend.

**What a refund does.** `refundOrder` claims the cancellation with an
`updateMany` whose predicate is `status: "PENDING"`, which is what stops two
concurrent refunds both paying. The floor matters: a `FULFILLED` order means the
prize was already handed over or the grant link was already sent, so refunding
it would pay the buyer back *and* return the stock to sellable. They would keep
the prize and the credits. Returning an already-shipped prize is a separate
operation with its own transition, and the error message says so.

A refund writes a `REFUNDED` ledger row, increments the balance by
`creditsSpent`, returns stock if the item is finite, and for the `passport`
category cancels the linked `PassportOrder` too. That last part is load-bearing:
an active order blocks another buy, so without it a refunded passport would
both block the rebuy and pay the maker twice.

`refundOrders` is the bulk version and stamps `cancelledAt` / `cancelledById`
itself, because `refundOrder` owns the credit and stock side effects and has no
business knowing who cancelled it. Bulk refund is SUPERADMIN-only.

**Addresses on the fulfillment queue.** The address columns are decrypted in the
page before the rows go anywhere, because `auth.ts` encrypts them at rest.
Without that the shipping label would print `v1:iv:ct`, and this is a
post-office run, so the failure mode is a parcel with no address on it.
`decryptPIIFields` returns `null` for a field it cannot read rather than the
envelope, which lands in the same withheld path as a missing column.

One caveat is surfaced in the drawer rather than hidden: the address shown is
the maker's HCA-verified address *claim*, not a confirmed shipping address for
this prize. Shop orders capture their own delivery address.

**The queue is a work list, not a browse.** Pending rows act inline with no
confirmation, because a confirmation step on the happy path is friction. Refund
is the exception: it returns credits, so it always confirms and states the
amount. The bulk bar always shows the count and the credits a refund would
return, because a bulk destructive action has to state its blast radius.

## Callback params turned into messages

These are the lists that drift. Each one is verified against the code as it
stands.

### `?next=` redirects

Two sinks, one validator. `lib/safe-next.ts` exports `safeNext(raw, fallback =
"/me")`, and both callers must use it:

| Caller | What it does with the result |
| --- | --- |
| `app/(site)/welcome/page.tsx` | `redirect(next)` once the question is answered, or immediately if the answer is already stored |
| `app/auth/popup-close/page.tsx` | `window.location.href = next` (twice) and the rendered `<a href>` |

`safeNext` resolves through the URL parser rather than a string prefix, and
compares the parsed origin against a sentinel. Browsers treat `\` as `/` for
special schemes, so a hand-rolled `startsWith("/") && !startsWith("//")` lets
`/\evil.com` through and the visitor lands on `https://evil.com/`. That is not
hypothetical: this page used to do exactly that, on all three sinks, and the
route is in `PUBLIC_PATHS`, so no session was needed to reach it.

Two rules in `safeNext` are load-bearing and easy to lose: it returns the
fallback for `/welcome` itself (a redirect loop would re-ask the question
forever), and it re-emits the parsed form so `\` and dot segments are already
normalised.

`app/(site)/welcome/safeNext.test.ts` duplicates the function rather than
importing it, because the real one is module-private inside a server component
that imports `next/navigation` and `@/auth`, neither of which loads under
`bun test`. Keep it in sync.

`/logout` is a page and not a handler, precisely so that GET does not clear the
session: an `<img src="/logout">` on another site would otherwise sign anyone
out. The confirm button is a real form POST to `/api/logout`.

### `?ysws=` and `?view=` on the dashboard

`dashboard/page.tsx`, `ysws-switcher.tsx` and `new-order-button.tsx` all read
`?ysws=`. An unknown or unowned id falls back to the first accessible YSWS. The
switcher rewrites the param rather than pushing an entry per selection.

### `?flagged=`, `?status=`, `?q=` on `/admin/projects`

`flagged` is a real server-side filter, not a client toggle, so the URL is
shareable.

### `?status=`, `?item=`, `?q=` on `/admin/shop/fulfillment`

The queue's tabs and filters live in the URL, with `readParams` as the single
source of truth. Local state is only for things that do not belong in a
shareable link. Typing in the search box uses `replace` rather than `push`, so
one keystroke does not become one back-button entry.

## The one-off visual work

A pile of decorative WebGL and pixel work. All of it is `aria-hidden`, all of it
respects `prefers-reduced-motion`, and all of it fails closed: if the dynamic
import or the shader throws, the page renders without it.

### `app/(site)/me/skin/`

Four files, mounted by `MeBackdrop` in the `/me` layout.

- `GliderHero` wraps page content in a `<section>` and runs `initGliderShader`
  on a hidden `<canvas>`. It un-hides the canvas only if the shader initialised,
  and `prefers-reduced-motion` returns before anything is created. `tone`
  picks the cell colour, `dither` controls both the shader's dither rows and
  whether `DitherBand` renders as a static fallback underneath.
- `DitherBand` is the no-WebGL path: a Bayer mask built in JS, emitted as an
  inline SVG data URI and cached per tone. Nothing animates.
- `PixelButton` is the chunky button used across `/me`.
- `MeBackdrop` picks the plain white background for `/me/shop` and
  `/me/leaderboard` and `GliderHero` for everything else.

`GliderHero` writes `data-glider-hero` on its section. `PixelTrail` reads that
attribute to decide its own colour, so removing it silently breaks the trail on
scroll rather than erroring.

### `lib/pixel/`

`PixelBlast` (used by `LandingPixelBackground`), `pixelTrail`, `gliderSim` and
`ditherBand`. Each is imported dynamically inside a `useEffect`, never at module
scope. That is not a micro-optimisation: a static import put three.js into a
shared chunk loaded by every route, including `/admin/*` and `/track/[token]`,
which render no site chrome at all.

`LandingPixelBackground` is a fixed full-viewport layer behind the landing
content with `pointer-events-none`. `PixelTrail` is a fixed overlay at
`z-index: 14` that only starts above 768px and only without reduced motion,
and it listens to `pointerover` on `.pix-card, .pix-artifact` to flip colour
when the pointer is over a card.

### `FooterDither`

A three.js Bayer shader in the site footer, loaded on demand. The parameters
that look arbitrary are not:

- Particles are white on dark green, so `patternDensity` going **up** means more
  white, not less.
- The UV is quantised per 16px cell, so `scale: 2` varies slowly enough for even
  grain. A high value made lit cells cluster into blobs with dead green between.
- Coverage maths: a cell lights on `step(0.5, feed + bayer)` where
  `feed = base + (D - 0.5) * 0.3` and `bayer = Bayer8(...) - 0.5`. At
  `D = 1.5` about 15% of cells light, `D = 1.1` about 3%, `D = 0.5` none.
- The colour is pure white on purpose. Page grounds are white, and a warm
  off-white speckle read as beige. Over the green footer the two are
  near-indistinguishable anyway.
- The texture fades across the band the footer copy sits in, and the last
  stretch is cleared. Particles and footer text are both white, so any speck
  landing on a glyph erases it. A text-shadow halo does not work at this
  tracking and leading; the halos of neighbouring lines merge into a smudge.

### `PassportLogoIntro`

The page-load logo intro: the passport mark blooms in the centre, shrinks into
the top-left corner and hands off to the header's wordmark. Mounted in the site
layout, so it plays on every page except `/`.

The handoff is expressed in CSS (`:has(.logo-intro-passport)`) rather than by
setting an attribute on `<html>`, because `:has()` matches from the first paint.
An attribute set from an effect lands after hydration and lets the wordmark flash
in early; mutating `<html>` from an inline script fixes that but is a hydration
mismatch React will not patch over.

The mark leaves the corner on the animation's own `end` event, not a timer, so
the wordmark cannot appear before the mark has left. There is a timeout safety
net because a throttled background tab can swallow `animationend`.

### `MadeWith`

Rotating words in the footer, WCAG 2.2 SC 2.2.2. Hover, focus and reduced motion
all stop the rotation. Under reduced motion the interval is never created at
all, so nothing is polling, and both timers are cleared on swap so an in-flight
word cannot overwrite after the rotation is held.

### `rework.css`

`app/(site)/landing/rework.css` is a self-contained landing-page stylesheet with
its own six-colour palette, prefixed `--rw-*` and `.rw-*`. It is the one place
in the product that is not `app/globals.css`, and the file said so itself at the
top before the comment came out. Treat it as legacy: it is 900 lines of
hand-written CSS sitting next to a Tailwind site, and it is the first candidate
for deletion if the landing page is ever rebuilt.

`FloatingPassport` is the interactive hero. Two transform channels are in play:
CSS `translate`/`rotate` drive the idle float and the inline `transform`
carries the drag offset. They are separate properties, so the browser applies
them in sequence rather than one overwriting the other, and the float keeps
running under the drag. `MAX_PULL` is 26px and `RETURN_MS` is 620ms. The drag
offset is a ref, not state, so a move never triggers a React render.

## Smaller things that will bite

**`ServerTable` vs `DataTable`.** `ServerTable` is the one to use in a server
component: it accepts render functions because it never crosses the boundary.
`DataTable` is the client one with sorting and filtering. Using `DataTable` in a
server page is what forces rows to be serialised as props.

**One `<main>` per page.** `SiteMain` in the site layout already renders
`main#main-content`, so pages under `(site)` use a `<div>`. `SidebarInset` does
the same for the console layouts. Two nested `<main>` elements are two
landmarks, not one.

**`--site-header-h`.** The site header is fixed, so every page needs clearance
for it. `HeaderHeightProbe` measures the live header and publishes its height as
this variable on `<html>`; `SiteMain` applies it. Call sites keep a static
fallback for the first paint. Changing the header's padding or logo moves the
clearance on its own, which is the whole reason for the probe.

**`Colophon` contrast.** `LandingPixelBackground` uses `bg-[#006B3F]`, which is
`--govuk-green`, and `RecipientLayout` uses black for its band rather than the
`#01bbff` it used to. Both were off-palette. The bulk bar is one of the few
things `globals.css` names as entitled to float, so it takes the sanctioned
elevation rather than inventing one, and it is opaque rather than blurred because
rows used to show through it.

**`StatusBadge` variants.** These were `govuk-tag--yellow` and friends, and
`globals.css` only ever defined `.govuk-tag` and `.govuk-tag--grey`. The four
colour modifiers did not exist, so every state fell through to the base blue on
the public tracking page: Delivered, Cancelled, Error, Pending and Awaiting were
all the same tag. They now point at the `--color-status-*` pairs.

**`/admin/projects/[id]` double-dip read.** Whether each approval carried a
stated reason for cutting hours is read from `AuditLog.afterValue`, not from a
column of its own, because the webhook already writes `unexplainedDeflation`
there for every approval. `afterValue` is jsonb, so this is one indexed lookup on
`(entityType, entityId)` rather than a scan.

**HCA eligibility (`yswsEligible`) refuses only on an explicit `false`.** A
`null` means Hack Club Accounts did not send the flag, which is not the same as
"ineligible". Refusing on `null` would mean one upstream change silently stops
the whole programme shipping, so null is surfaced to admins instead.

**`newOrderAction` needs the `ORGANIZER` role checked as well as org
membership**, for the demotion reason above.

**`/admin/projects/[id]` status override** writes `reviewedById` (the actor, in
the machine-readable column) and `reviewReason` (the admin's own words, shown to
the maker), and nulls `ariDecision` so a stale webhook cannot re-decide it. The
reason is required on the form. It refuses `ACCEPTED`
(`isAdminSettableStatus`), because credits are the payout and approval is
Ari's, and it refuses to move a submission whose credits have already been
awarded.

**Ari owns review.** Decisions arrive by webhook at
`app/api/webhooks/ari/route.ts`; `app/actions/review.ts` is a `"use server"`
module with `export {}` and no actions. An admin cannot write `ACCEPTED`.