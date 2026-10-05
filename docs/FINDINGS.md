# Findings

Open defects and open decisions, verified against the tree. Anything resolved has
been removed rather than left with a strikethrough, because a register you cannot
trust is worse than no register.

Each entry was re-checked against the code on 2026-10-06. Where a claim here came
from an agent report rather than from reading the code, that is said, because three
such claims did not survive checking during this run.

Ordered by how much it would hurt if it went wrong.

---

## 1. The pushed Airtable record cannot be released

`recWyuviR9b5hBCAD`, the only record in the YSWS Project Submission table, still
has no Screenshot, no technical assessment, and an unticked release checkbox.

```
Screenshot                                 null
Justification - Specific Technical Features  null
Automation - Submit to Unified YSWS         null
Automation - Status                        1–Pending Submission
```

**The code is not at fault.** It writes the screenshot and requires it
(`lib/unified.ts`), and it writes the technical assessment from Ari. I said
otherwise twice before checking; both halves were wrong.

**It is also a test record.** Its description is 37 characters of keyboard mashing,
its Code URL and Playable URL are the same repository, and the two submissions
behind it have `ariApprovedHours` null with a `reviewReason` of `Approved by Ari.`

So there is no honest way to complete this row, and releasing it would put a test
entry carrying a real home address and date of birth into Unified. My
recommendation is to delete it rather than repair it. That is a write to a shared
ops base, so it is the owner's call and nothing has been done.

Whether anything has reached Unified: no. `ships.hackclub.com` returns 8405 entries
and none are ours.

Full reasoning in `docs/HOURS-POLICY.md`.

---

## 2. The justification refusal switches the handoff off

`lib/unified.ts` refuses the push when Ari sends no `technical_features`, naming
the column and `#hq-ari`.

That is the correct direction under R1 and R13, and it is the only honest option:
the alternatives are a blank always-required column, which is spot-check verdict #8
and a fine, or inventing prose that a spot-checker would read as a weak
justification.

But it means that if Ari approves without an assessment, **nothing** reaches
Unified, including records that used to ship. That is a revenue decision.

Evidence it should be fine: in `#hq-ari-embassy`, santi posted "hours justification
is now on for every program" with a screenshot of the review form showing a locked,
required field labelled Technical features.

Evidence to stay careful: both of our approved rows predate that, and Ari cannot
re-send it on request. `AriShips.status()` returns only `id`, `external_id`,
`version`, `phase` and `decision`, so there is no read-back path.

Watch `technicalFeaturesCaptured` in the `SUBMISSION_ACCEPTED` audit row. It is the
cheapest way to see this coming instead of discovering it in production.

---

## 3. `EMAIL_PROVIDER` defaults to mailpit, so a misconfigured deploy reports success and sends nothing

`lib/email/send.ts:19`. `EMAIL_PROVIDER` defaults to `mailpit`. A production deploy
that forgets to set it delivers to `http://127.0.0.1:8025` and reports success on
every send.

`lib/env.ts` checks that a provider is configured when `FEATURE_EMAIL` is true, but
`MAILPIT_URL` always has a default, so the check passes.

This is the only item here that fails silently in production and looks like it
worked. A passport order confirmation that never arrives is a support problem with
no error anywhere.

**Deliberately untouched.** The owner asked for no email work in this pass.

Related, for whoever does pick it up: with `EMAIL_PROVIDER=loops`,
`lib/email/providers/loops.ts` sends only `email` and `dataVariables`. Subject, HTML
and text are discarded and the body comes from a Loops dashboard template, so a
copy change in `email.service.ts` reaches nobody and nothing in the repo notices.

---

## 4. Duplicate order emails can be sent, silently

`EmailDelivery` has `@@unique([orderId, eventType])`. Two paths never check it.

`deliverOrderEmail` guards `shipped` and `delivered` with a `findFirst`, but not
`created` or `details`. `app/actions/org.ts` and `app/actions/recipient.ts` can both
fire `details` for the same order, and `app/actions/org.ts` has two separate
`created` call sites.

On a second call the provider send succeeds, then `prisma.emailDelivery.create`
throws the unique violation. `sendEmail` catches that, tries to write a `failed`
row, that throws the same violation, and the bare `catch` swallows it. The function
returns `{ok: false}`, the log records nothing useful, and the recipient has had two
emails.

**Deliberately untouched.** Email work was deferred for this pass.

---

## 5. `POST /api/uploads` compares Origin inline instead of using `isSameOrigin`

`lib/image-upload-handler.ts`. The other four POST routes were moved off an inline
`Origin` comparison to `lib/same-origin.ts`, because an inline comparison breaks
behind Caddy. This one was missed.

Not exploitable today, because the proxy gate covers it. Latent: the day the proxy
gate changes, this route behaves differently from its siblings and nobody will
remember why. One line, using a helper that already exists.

---

## 6. `retention.ts` duplicates the scrub state list with nothing asserting they agree

`SCRUB_STATES` at the top holds the three enum values. The CTE writes the same
three as string literals. No test asserts they match, so a change to one is a
silent behaviour change in an irreversible delete.

---

## 7. `/api/feedback` GET checks admin before the rate limit

`app/api/feedback/route.ts`. Every other route rate limits first, then authorises.
This one does the reverse, so unauthenticated callers get an authorisation answer
instead of a rate-limit answer. A small information leak about whether the endpoint
exists, and cheap to assert on.

---

## 8. `touchApiKeyLastUsed` swallows every error

`lib/ysws-context.ts`. Including a write that fails for a reason other than
transient network trouble. `apiKeyLastUsed` then drifts silently and nothing
surfaces it.

---

## 9. `lib/email/templates.ts` is dead and interpolates HTML unescaped

Nothing imports `renderRecipientFormEmail`. It interpolates `recipientName` into
HTML with no escaping, unlike the `esc` helper in `email.service.ts`.

Dead code that is a trap for whoever finds it next. Delete it rather than fix it.
Email work was deferred, so it is still here.

---

## 10. `lib/services/README.md` has drifted from the code

- It names four services. There are nine, and `fulfillment.service.ts`, the one that
  moves money back out, is the biggest omission.
- "Framework-agnostic, no `next/cache` imports" is false.
  `streak-leaderboard.service.ts` imports `unstable_cache`, and has to: the route it
  serves is `force-dynamic`, so `revalidatePath` is a no-op and a full-table GROUP BY
  ran on every page load.
- "Mutations create audit logs" is half true. Credits, shop, fulfilment and order
  mutations create no audit rows; the action modules do it in the same transaction,
  which is the better design because the service has no idea who the actor is.

---

## 11. The admin PII tier is enforced by convention, not by the type system

Twelve call sites apply `hasPIIAccess` plus a `select` by hand. A new page that
forgets gets no compile error and no test failure.

Two real instances were found and fixed: two actions rendering a maker's legal name
to an ADMIN, and six order and YSWS reads that were not org-scoped while every write
was.

Partly mitigated: the behavioural tests in `tests/admin-order-reads.test.ts` mock
prisma, call the real page functions and inspect the query arguments, and the guard
test walks every admin page. So the reads and the pages are now covered. The general
shape of the problem, that the safe path is the one you have to remember, is not.

---

## 12. Avatar fetch does not defend against DNS rebinding

`app/api/avatar/[userId]/[rev]/route.ts`. `isFetchableImageUrl` blocks literal
loopback, private ranges, and the decimal, hex and octal IPv4 spellings. A hostname
that resolves to `127.0.0.1` still passes, so the check is on the name and not on
where the name points.

Bounded by a four hop redirect cap, a 512 KiB cap, and the proxy's session gate.
The exposure is a fetch to an attacker-named host from inside the network, not an
open proxy.

Closing it means pinning the resolved IP to the connection or routing through an
egress proxy. Left as a known limitation because both are larger changes than this
pass should make unasked.

---

## 13. `tests/api-auth-coverage.test.ts` carries an open `TODO(owner)`

On whether any avatar source is PII-bearing. Unowned and unresolved for months.

---

## Resolved during this run, kept here so they are not redone

- **The over-18 age override was unfixable.** The gate refused at 18 and told a human
  to fill a column then re-run, but nothing ever read the column back, and no row
  existed to fill. Every maker aged 18 or over could never be shipped. Fixed, and
  the recovery now works.
- **The credit ceiling** allowed a million credits in one award. Now 2,000 hours,
  and a figure above it pays zero.
- **...and that zero was invisible.** No audit flag, no maker notice, admin saw
  "+0 credits". Now a named audit action, filterable fields and a line in the
  maker's own note.
- **`lib/order-batches.ts` generated invalid SQL in three of four queries.** The
  batch tools had never run against a database.
- **A NULL `orgId` could pass the one guard written to fail closed**, because
  `NOT NULL` is `NULL`.
- **Six admin reads were not org-scoped** while every write was.
- **Two admin actions rendered a legal name to an ADMIN.**
- **The Hackatime date-range column** did not match the base's documented
  per-project format. Now it does, byte for byte.
- **`Justification - Specific Technical Features` was never written.** Now written
  from the reviewer's own words.
- **All ~4,300 source comments removed**, knowledge moved to 14 docs in `docs/`.
- **The database was reset**, and `prisma migrate diff` reports no difference
  between the migrated database and `schema.prisma`.

---

## Not defects, recorded so they are not rediscovered

- `Optional - Override Hours Spent` blank is probably correct. The `Optional -`
  prefix means it is not required.
- `Optional - Override Hours Spent Justification` absent is expected, per R17.
- `Automation - Unified Justification` being populated does not mean the automation
  ran. It is a formula. I believed otherwise for a while.
- The YSWS guidelines are behind authentication with no logged-in session here.
  Every guideline quote comes from an earlier read in this run.
- Three `sharp` tests always fail on this machine for lack of `libstdc++.so.6`.
- A bare `bun test` manufactures phantom failures. `mock.module` is process-global
  in Bun. See `docs/TOOLING.md`.