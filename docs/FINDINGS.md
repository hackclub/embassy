# Findings

Running list of things found and not yet fixed. Each one is a real defect or an
open decision, verified against the code at the time it was written.

Ordered by how much it would hurt if it went wrong.

---

## 1. The credit ceiling permits a million credits in one award

`lib/helpers.ts`, `creditsForHours`

```ts
return Math.floor(Math.min(Math.max(hours, 0), MAX_REVIEWABLE_HOURS) * CREDITS_PER_HOUR);
```

`MAX_REVIEWABLE_HOURS` is `100_000` (`lib/constants.ts:172`) and
`CREDITS_PER_HOUR` is `10` (`lib/constants.ts:14`). So the clamp that exists to
stop an inflated hours figure allows `1_000_000` credits.

Where the number comes from: `app/api/webhooks/ari/route.ts:130` calls
`creditsForHours(creditedHours)`, where `creditedHours` is
`event.review.approved_hours` straight off the webhook, falling back to the
recorded Hackatime total.

Why it is not an emergency: the webhook is authenticated with the Ari SDK's
constant-time HMAC, so a maker cannot reach this. It would take a bug at Ari, or
someone holding the shared secret.

Why it is still wrong: the comment states the clamp's purpose, which is to stop
an inflated value throwing inside the Ari transaction and rolling back the
delivery receipt so Ari retries the same approval forever. A ceiling of
`100_000` does not serve that purpose either. It is high enough that it does not
bound the payout it was introduced to bound.

What I would do: pick a ceiling that means something for this program and state
the reasoning in `DECISIONS.md`. A gap year is 8760 hours, so something in the
low thousands covers a legitimate outlier with room to spare. Separately, decide
whether an hours figure above the ceiling should clamp silently or refuse the
award, because clamping silently pays the maximum for a nonsense number and
refusing leaves the submission stuck.

Not changed. `lib/helpers.ts` and `lib/constants.ts` were being edited by another
agent at the time.

---

## 2. `EMAIL_PROVIDER` defaults to mailpit, so a misconfigured deploy reports success and sends nothing

`lib/email/send.ts:19`

`EMAIL_PROVIDER` defaults to `mailpit`. A production deploy that forgets to set
it delivers to `http://127.0.0.1:8025` and reports success on every send.

`lib/env.ts:259` does check that a provider is configured when `FEATURE_EMAIL` is
true, but `MAILPIT_URL` always has a default, so the check passes.

This is the one on this list that fails silently in production and looks like it
worked. A passport order confirmation that never arrives is a support problem
with no error anywhere.

Related, and worth knowing before anyone edits a template: with
`EMAIL_PROVIDER=loops`, `lib/email/providers/loops.ts` sends only `email` and
`dataVariables`. Subject, HTML and text are discarded and the body comes from a
Loops dashboard template. So a copy change in `email.service.ts` reaches nobody,
and nothing in the repo would notice.

---

## 3. Duplicate order emails can be sent, silently

`EmailDelivery` has `@@unique([orderId, eventType])`. Two paths do not check it.

`deliverOrderEmail` guards `shipped` and `delivered` with a `findFirst`, but not
`created` or `details`. `app/actions/org.ts:365` and `app/actions/recipient.ts:350`
can both fire `details` for the same order, and `app/actions/org.ts` has two
separate `created` call sites.

On a second call the provider send succeeds, then `prisma.emailDelivery.create`
throws the unique violation. `sendEmail` catches that, tries to write a `failed`
row, that throws the same violation, and the bare `catch` swallows it. The
function returns `{ok: false}`, the log records nothing useful, and the recipient
has had two emails.

Fix is to make the guard cover every event type, and to catch the unique
violation on the insert rather than relying on the pre-check.

---

## 4. The credit ceiling permits a million credits in one award

`lib/helpers.ts`, `creditsForHours`

```ts
return Math.floor(Math.min(Math.max(hours, 0), MAX_REVIEWABLE_HOURS) * CREDITS_PER_HOUR);
```

`MAX_REVIEWABLE_HOURS` is `100_000` (`lib/constants.ts:172`) and
`CREDITS_PER_HOUR` is `10` (`lib/constants.ts:14`). So the clamp that exists to
stop an inflated hours figure allows `1_000_000` credits.

Where the number comes from: `app/api/webhooks/ari/route.ts:130` calls
`creditsForHours(creditedHours)`, where `creditedHours` is
`event.review.approved_hours` straight off the webhook, falling back to the
recorded Hackatime total.

Why it is not an emergency: the webhook is authenticated with the Ari SDK's
constant-time HMAC, so a maker cannot reach this. It would take a bug at Ari, or
someone holding the shared secret.

Why it is still wrong: the clamp's stated purpose is to stop an inflated value
throwing inside the Ari transaction and rolling back the delivery receipt so Ari
retries the same approval forever. A ceiling of `100_000` does not serve that
purpose either. It is high enough that it does not bound the payout it was
introduced to bound.

What I would do: pick a ceiling that means something for this program and record
the reasoning in `DECISIONS.md`. A gap year is 8760 hours, so something in the
low thousands covers a legitimate outlier with room to spare. Separately, decide
whether a figure above the ceiling should clamp silently or refuse the award,
because clamping silently pays the maximum for a nonsense number and refusing
leaves the submission stuck.

---

## 5. The pushed record has no screenshot

`recWyuviR9b5hBCAD`, the only record in the YSWS Project Submission table.

`Screenshot` is a `multipleAttachments` column and it is empty. Spot-check
verdict #8 is a blank required field, so the record would most likely pick up a
fine the moment anybody releases it.

### The code is not at fault, and I said it was

I told the owner twice, here and on Slack, that `buildUnifiedFields` neither
writes nor requires a screenshot. Both halves are wrong and I repeated it without
checking:

- It **does** write the field. `lib/unified.ts:407` has
  `Screenshot: [{ url: input.screenshotUrl, filename: screenshot.filename }]`, and
  has done since `da695dc` on 2026-10-01.
- It **does** require it. `checkScreenshotUpload` refuses a blank or non-https URL,
  refuses one not hosted under the program's own upload path, and refuses one this
  deployment cannot verify. Added in `5a9cb21` on 2026-10-04.

The record was created 2026-09-30, before either. So this is one stale record, not
a code gap, and the fix is to backfill the field on that row rather than to change
any code.

The gate is demonstrably live: the other ACCEPTED submission in the database failed
with `Required fields missing: Screenshot`, which is that check refusing to push.

`Justification - Specific Technical Features` is empty on the record too, and that
one **is** a real code gap: `grep -c 'Specific Technical Features' lib/unified.ts`
returns 0, so the app never writes it and the combined-justification formula does
not guard it, which is why it renders as a dangling empty heading. The guidelines
mark it "Always required".

Checked against Unified directly: `ships.hackclub.com/api/v1/ysws_entries`
returns 8405 entries and none are ours, under any program name. The record has
never been forwarded.

### What is actually blocking the release

A human ticking `Automation - Submit to Unified YSWS`. That checkbox is the
trigger, and nothing is waiting on the hours fields.

`Automation - Status` is a formula whose fallthrough is `1–Pending Submission`, so
that status is not a state anyone chose. `Automation - Unified Justification` is
also a formula, so its being populated does not mean the automation ran.
`Automation - YSWS Record ID` is empty, which settles it.

The hours column is `Optional - Override Hours Spent`. The `Optional -` prefix
means leaving it blank is probably correct rather than an oversight. I got this
wrong on the first pass and recommended the opposite. The correction and the
reasoning are in `docs/HOURS-POLICY.md`.

### The privacy point, which stands on its own

The record's date of birth puts its author at 16. It carries a full name, home
address and that date of birth. The only thing between that and Unified is one
unticked checkbox, which is a deliberate human gate and the right design.

This is not a code defect. The over-18 gate in `lib/unified.ts` refuses at 18 and
above, because the Unified override applies to adults, and the minimum-age floor
is 13. A 16-year-old passes both, which matches the published guidelines. I read
the gate rather than inferring it from the field name.

The personal details themselves are not written down in this repo.

---

## 6. `refundOrders` is not idempotent in one direction

`lib/services/fulfillment.service.ts:222`

It calls `refundOrder` per order and collects failures. `refundOrder` throws
`already_cancelled` on an order somebody else already refunded, so that id lands
in `failed` with the message "Order is already cancelled."

The admin sees a partial failure for work that is actually done, and the batch
result is not distinguishable from a real failure. The fix is to treat
`already_cancelled` as success in the batch path.

---

## 7. `addCredits` defaults to the global Prisma client

`lib/services/credits.service.ts:29`

The ledger insert and the balance increment then become two autocommit
statements, so a failure between them leaves a `CreditTransaction` row with no
matching balance.

Both current callers pass a transaction, so nothing is broken today. But
`spendCredits` and `adjustCredits` are the ones with a default that bites, and
this is the same bug that `adjustCredits` once had.

---

## 8. Avatar fetch does not defend against DNS rebinding

`app/api/avatar/[userId]/[rev]/route.ts`

`isFetchableImageUrl` blocks literal loopback addresses, private ranges, and the
decimal, hex and octal IPv4 spellings. A hostname that resolves to `127.0.0.1`
still passes, so the check is on the name and not on where the name points.

Bounded by a four hop redirect cap, a 512 KiB response cap, and the proxy's
session gate on `/api/avatar`. The exposure is a fetch to an attacker-named host
from inside the network, not an open proxy.

Closing it properly means pinning the resolved IP to the connection or routing
through an egress proxy. Recorded as a known limitation rather than a fix,
because both are a larger change than this pass should make unasked.

---

## 9. `retention.ts` duplicates the scrub state list with nothing asserting they agree

`SCRUB_STATES` at the top holds the three enum values. The CTE writes the same
three as string literals. No test asserts they match, so a change to one is a
silent behaviour change in an irreversible delete.

---

## 10. `POST /api/uploads` compares Origin inline instead of using `isSameOrigin`

`lib/image-upload-handler.ts`

The other four POST routes were moved off an inline `Origin` comparison to
`lib/same-origin.ts`, because an inline comparison breaks behind Caddy. This one
was missed.

Not exploitable today, because the proxy gate covers it. Latent: the day the
proxy gate changes, this route behaves differently from its siblings and nobody
will remember why.

---

## 11. `/api/feedback` GET checks admin before the rate limit

`app/api/feedback/route.ts`

Every other route rate limits first, then authorises. This one does the reverse,
so unauthenticated callers get an authorisation answer instead of a rate-limit
answer. A small information leak about whether the endpoint exists, and cheap to
assert on.

---

## 12. `touchApiKeyLastUsed` swallows every error

`lib/ysws-context.ts`

Including a write that fails for a reason other than transient network trouble.
`apiKeyLastUsed` then drifts silently and nothing surfaces it.

---

## 13. `lib/email/templates.ts` is dead and interpolates HTML unescaped

Nothing imports `renderRecipientFormEmail`. It interpolates `recipientName` into
HTML with no escaping, unlike the `esc` helper in `email.service.ts`.

Dead code that is a trap for whoever finds it next. Delete it rather than fix it.

---

## 14. `lib/services/README.md` has drifted from the code

Three real drifts, found while checking the services:

- It names four services. There are nine. `fulfillment.service.ts` is the
  biggest omission and it is the one that moves money back out.
- Principle 1, "framework-agnostic, no `next/cache` imports", is false.
  `streak-leaderboard.service.ts:1` imports `unstable_cache`. It has to: the
  route it serves is `force-dynamic`, so `revalidatePath` is a no-op and a
  full-table GROUP BY ran on every page load.
- Principle 5, "mutations create audit logs", is half true. Credits, shop,
  fulfilment and order mutations create no audit rows. The action modules do it,
  in the same transaction, which is the better design because the service has no
  idea who the actor is.

---

## 15. `tests/api-auth-coverage.test.ts` carries an open `TODO(owner)`

On whether any avatar source is PII-bearing. Unowned and unresolved.

---

## 16. The admin PII tier is enforced by convention, not by the type system

Fixed as part of this run in `app/actions/admin.ts`, where two actions rendered a
maker's legal name to an ADMIN when legal names are SUPERADMIN-only. See commit
`0b1c32f`.

The wider problem it exposed: twelve call sites apply `hasPIIAccess` plus a
`select` by hand. A new page that forgets gets no compile error and no test
failure. A helper that takes the query rather than the result would make the safe
path the default. Right now the default is unsafe and every author has to
remember.

---

## Not defects, recorded so they are not rediscovered

- `Optional - Override Hours Spent` being blank on our record is probably correct.
  The `Optional -` prefix means it is not a required field. See finding 5 and
  `docs/HOURS-POLICY.md`.
- `Optional - Override Hours Spent Justification` being absent is expected. R17 in
  `CONTEXT.md` says a smaller YSWS using Airtable directly should leave the
  combined field empty and let the formula build it from the individual
  `Justification - ...` fields. Do not "fix" it.
- `Automation - Unified Justification` being populated does not mean the
  automation ran. It is a formula. I believed otherwise for a while.
- The YSWS guidelines are behind authentication and there is no logged-in browser
  session in this environment. Every guideline claim in these docs comes from an
  earlier read in this run, when a session existed. Logged as Q1 in
  `OPEN_QUESTIONS.md`.
- The database reset has not been run. Data is intact and a dump is at
  `/tmp/opencode/pre-reset/dump.sql`.
- `bun test` run bare manufactures phantom failures, including
  `Export named 'unstable_cache' not found`. That import does exist, at
  `lib/services/streak-leaderboard.service.ts:1`. It is the process-global
  `mock.module` problem in `CONTEXT.md` section 7. An agent reported 15 failures
  in `/me` from running it bare; with the authoritative command that directory is
  47 pass, 0 fail.

---

## Security audit, refreshed

Full audit with twelve ranked findings: `docs/SECURITY-AUDIT-2.md`. The prior
`SECURITY_AUDIT_OWASP_2025.md` is dated 2026-10-04 and much has changed since.

### Fixed already, confirmed present

All 59 mutating server actions re-check authorization themselves. There is not
one that trusts the page that rendered its form. The rate limiter fails closed,
the webhook body is capped before the HMAC, tokens expire, the PII key is
required, the dev bypass stopped trusting a client `Host` header,
`set-superadmin` requires `--email` and `--yes`, all 22 admin pages guard
themselves, and CI has a SHA-pinned dependency gate. The Ari webhook HMAC was
checked against the installed SDK source and matches.

### Open, and the one that matters

**Admin order reads are not org-scoped.** `app/(admin)/admin/orders/page.tsx`
does a `findMany` with no `where` clause; `orders/[id]/page.tsx` does a bare
`findUnique`. Every write is scoped through `requireOrderAccess`. So an ADMIN
sees every order in every org: recipient email, notes, courier tracking numbers
and the event feed. The PII tier is now correct, so this is a cross-programme
recipient list rather than a name disclosure, but it is real and it is one
`where` clause on three queries. `orgScopeFor` already exists for this.

**`SUPERADMIN_EMAILS` grants god mode invisibly.** `lib/org.ts` matches on the
session email while the database role still reads `PARTICIPANT`. So
`setRoleAction` cannot see the grant and the last-superadmin guard counts a
smaller population than the one it is protecting. `.env.example` ships two
publicly-known addresses in that list.

Whether this is exploitable depends on whether HCA will issue an identity for one
of those addresses, which could not be checked from here.

### Checked and closed

**"A `/recipient/<token>` holder can redirect the order's email"** is rated
Medium in the audit. I traced it and it is much narrower.
`validateToken` (`app/actions/recipient.ts:50`) refuses unless the order is
`AWAITING_RECIPIENT_DETAILS`, so the address can only change in the window before
the recipient submits anything, and the token was delivered to that address.

Not closing it, because the proportionate fix (notify the previous address on
change) touches a flow that ships physical passports and is not a call to make
unattended. Recorded so it is a decision rather than an oversight.

---

## Done: the database was reset, and the schema is verified clean

Run 2026-10-05, on the owner's authorisation. `prisma migrate reset --force`
inside `nix develop`, with the real `DATABASE_URL` overriding the placeholder the
flake's `shellHook` injects, and
`PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION` set to the owner's own words.

Result: 0 submissions, 0 users, 0 projects, 42 migrations applied, 29 tables. The
11 submissions that were there included two ACCEPTED ones, so those are gone. The
Airtable record that referenced one of them is untouched, since it lives in
Airtable, not here.

Backups, both intact:

- `/tmp/opencode/pre-reset/dump.sql`, taken earlier in the run
- `/tmp/opencode/pre-reset-2/dump.sql`, taken immediately before this reset,
  1.8 MB, 29 tables

No seed ran. `prisma.config.ts` declares no seed, so this is a complete wipe
rather than a reset-and-repopulate, which is what "completely" asked for. If you
want demo data back, `prisma/seed.ts` refuses without `FORCE_SEED=1`.

### The schema landmine is closed, and now proven rather than asserted

Earlier in the run, tables were created by migrations but never declared in
`schema.prisma`, so the next migrate would have emitted `DROP TABLE` for them. They
are declared now.

The proof is not an inspection of the schema, it is a diff:

```
prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
No difference detected.
```

The live database was built entirely from migrations, so if any table existed in
one and not the other, this would show it. `OrderBatch` and `OrderBatchPassport`
both exist as tables, and `Submission.ariApprovedHours` exists.

Worth knowing for next time: `prisma migrate diff --from-migrations` needs
`shadowDatabaseUrl` set in `prisma.config.ts`, which it is not. Diffing the live
datasource against the schema needs no shadow database and answers the same
question.

---

## `Justification - Specific Technical Features`: needs a reviewer, not a derivation

Marked "Always required" in the guidelines, spot-check #14, and we never write it.
`grep -c 'Specific Technical Features' lib/unified.ts` is 0.

Full research in `docs/RESEARCH-JUSTIFICATION.md`. The short version:

**It cannot honestly be derived.** Ari sends `note_to_maker`, which is prose
addressed to the maker. Four other programs all fill this field with a reviewer's
words, never the maker's, and one of them runs a linter that blocks
builder-addressed text because fines called it out specifically.

**Our data has nothing usable anyway.** Both ACCEPTED submissions have
`ariApprovedHours` null and `reviewReason` equal to the 16-character string
`Approved by Ari.`

**What the other programs do**, which is the useful part:

| Program | What it writes |
| --- | --- |
| `hackclub/playground` | A `review_judgement` field its own model refuses to be blank |
| `hackclub/3am-ysws` | Project description plus the reviewer's note to the maker |
| `hackclub/forge` | A required box, 40 character floor, with a linter for phrases that drew fines |
| `hackclub/breadboard`, `hackclub/fallout` | Skip it and fill the override field instead, so the formula takes the other branch |

House style across all of them: an inventory of concrete implementation, named as
the work that accounts for the hours. Never a project title, never a language list.

**What I did not do.** I did not invent prose. There is no reviewer surface for
this in our app, so there is nothing to derive from, and the column is documented as
having no description in the base either, so nothing in the table constrains it.

The order that makes sense: ask Ari in `#hq-ari` why it sends no hours figure and
no review prose we can use, then give a reviewer somewhere to write this, then add
roughly ten lines to `buildUnifiedFields` that refuse rather than invent.

---

## The Hackatime date-range field does not match the base's own documented format

`Justification - Hackatime Project Name(s) + Date Range(s)`.

The base describes the column like this:

```
hackatime-project 7/20/2026-7/22/2026, hackatime-project-2 7/21/2026-7/23/2026
```

Comma-separated, each project with **its own** start and end date.

`lib/unified.ts:409` writes one date for every project:

```
ara, arcane.fallout, button (tracking since 2026-09-01)
```

So both the granularity and the shape are wrong against the authoritative
description.

**Correction: I claimed three other programs emit per-project ranges. That is
wrong.** Reading their code rather than their READMEs, of the five reachable repos
only `playground` writes this column at all, and its value carries a range that is
`ProgramWindow`, the program's own constant, shared across every project and read
from its own snapshot rather than from Hackatime. `3am-ysws`, `forge`, `fallout`
and `breadboard` write no `Justification - ` fields at all; they take the
override-justification branch instead.

Slack agrees rather than contradicting this. felix describes reviewers hand-typing
project names and then going to find date ranges, and Jolly answers a maker asking
which range to submit by giving them the program's own dates. Recurring across
every help channel: makers asking about a start date mean when the programme began
counting, not when their project began.

So the column description is a specification, not a description of what anyone
does. That reframes it. We are not behind a de facto standard; we are the only ones
taking the description literally, which is either diligence or a mistake depending
on whether a spot-checker reads it the same way.

**The data exists, so it is fixable.** Full research in
`docs/RESEARCH-HACKATIME-RANGES.md`. Hackatime's
`/api/v1/users/{uid}/projects/details` returns `first_heartbeat` and `last_heartbeat`
per project, which is exactly the range the column wants. It needs the maker's own
token, which we already store, and it works with public stats disabled.

The trap is that `start` and `end` must be passed explicitly, because omitted they
default to the last year and silently report a wrong first date.

---

## Correction: three fields are unguarded in the formula, not one

`docs/HOURS-POLICY.md` said `Justification - Specific Technical Features` is the
only `Justification - ...` field the combined formula does not guard. Reading the
formula directly: three are bare concatenations, that one plus
`Justification - Submitter Hackatime ID` and
`Justification - Hackatime Project Name(s) + Date Range(s)`.

Harmless for us, since the push refuses any submission without a Hackatime source,
so the latter is always present. The conclusion in that document stands; its
mechanism was wrong.
