# Findings

Open defects and open decisions, verified against the tree. Anything resolved has
been removed rather than left with a strikethrough, because a register you cannot
trust is worse than no register.

Each entry was re-checked against the code on 2026-10-06. Where a claim here came
from an agent report rather than from reading the code, that is said, because three
such claims did not survive checking during this run.

Resolved items are kept here rather than deleted, under a `Resolved:` heading, so
the reasoning survives the fix. Item 11 is the one part-resolution in this file:
the access tier now has a type behind it, the select-by-hand pattern does not.

Ordered by how much it would hurt if it went wrong.

---

## 1. Resolved: the pushed record is gone

The owner deleted `recWyuviR9b5hBCAD`, the only row in the YSWS Project
Submission table. Verified: the table now returns zero records and the record id
returns 403.

That was the right call and it was mine to recommend. The row was a test record: a
37-character keyboard mash as the description, the same repository as both Code URL
and Playable URL, no screenshot, no technical assessment. The only submissions
behind it had `ariApprovedHours` null and a `reviewReason` of `Approved by Ari.`

There was no honest way to complete it, and releasing it would have copied a test
entry carrying a real home address and date of birth into Unified.

The table being empty also means there is nothing pending there at all, so the
release checkbox has nothing to be ticked on.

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

## 7. Resolved: `/api/feedback` GET checked admin before the rate limit

Verified what ran first: `getCurrentUserWithRole()`, which resolves the Auth.js
session and then does a `prisma.user.findUnique` for the role. So an
unauthenticated caller bought a session decode and a database round trip before
being told no, and got a 403 rather than a 429, which is the one status that
distinguishes "this endpoint exists" from a rate-limited one.

The rate limit now runs first. Response shape and status codes are unchanged:
429 with the standard headers when over quota, 403 `{error:"Forbidden"}` inside
quota without ADMIN, the array on success, 500 on a Redis failure.
`tests/feedback-rate-limit-order.test.ts` drives the real handler with a fake
limiter and a fake session and asserts the call order, so the two cannot swap
back unnoticed.

---

## 8. Resolved: `touchApiKeyLastUsed` swallowed every error

The bare catch is gone. It now logs `api_key_last_used_write_failed` through the
`api-auth` child logger with the error message and the YSWS id, and the request
carries on.

Logging rather than throwing is the right call here, and it is a different call
from the one `denied()` makes a few lines up. `denied()` swallows its audit
failure because the audit row is what makes a refused request answerable
afterwards; if it cannot be written the refusal still has to happen.
`touchApiKeyLastUsed` runs after the key has already been accepted, so failing
the request would turn a bookkeeping column into an availability dependency for
every API caller. Visible is enough.
`tests/ysws-api-key-last-used.test.ts` asserts the failure is logged once with
the right fields, that a valid key still resolves, and that a successful write
logs nothing.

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

## 11. Partly resolved: the admin PII tier now has types behind it

What was true: twelve call sites applied `hasPIIAccess` plus a `select` by hand, so
a new page that forgot got no compile error and no test failure.

What changed in `lib/org.ts`, two branded types and one constructor:

- `PIIAccess` is `boolean & { brand }`. It is assignable everywhere a boolean is,
  so none of the twelve existing call sites needed touching, but a literal `true`
  or a `hasRole(role, "ADMIN")` result will not satisfy it, and
  `redactForRole`'s second parameter is now `PIIAccess`. That is the compile
  error for the exact mistake that shipped twice in this repo: rendering a
  maker's legal name to an ADMIN by passing the wrong tier check.
- `PIIValue` is a branded string. `piiValueFor(role, value)` is the only thing
  that mints one and returns null for any role below SUPERADMIN, so "this string
  is a legal name" and "this string is a label" are different types.

`redactForRole` still takes an unbranded string as its first argument rather than
`PIIValue`. Tightening that would mean editing every admin page, which was out of
scope here. Until it is tightened, `piiValueFor` has no production caller, so the
value brand is available but not yet load-bearing anywhere; the access brand is
load-bearing at both `redactForRole` call sites today and at every future one.

Both runtime checks are untouched. `hasPIIAccess` still answers the same question
it did; the brand is on top of it, not instead of it. `orgScopeForActor` and
`orgScopeWhere` are not touched at all, and `lib/org-scope.test.ts` still passes
unchanged.

Both runtime checks are untouched. `hasPIIAccess` still answers the same question
it did; the brand is on top of it, not instead of it.

Verified this is a real constraint, not a comment: `redactForRole(name,
hasRole(role, "ADMIN"))` fails `bunx tsc --noEmit`, and
`redactForRole(name, hasPIIAccess(role))` compiles.

Still open: the `select`-by-hand pattern. A page can still write
`recipientName: true` in a select and never consult the tier at all. What catches
that today is `tests/admin-page-guards.test.ts`, which greps every admin page
source for `recipientName` without `hasPIIAccess` and for a select shape that is
not the gated ternary. It is a text test and it is a real test, but it is not the
compiler. Closing it properly means a typed select helper that takes the tier and
returns the field set, so the shape cannot be written by hand.

---

## 12. Resolved: the avatar fetch pins the address it validated

The claim was right, and it is worth being precise about why. `isFetchableImageUrl`
judged the name, `fetch` then resolved that name itself, and the two resolutions
are two separate lookups. Nothing tied the address that was checked to the address
that was dialled, which is exactly the rebinding window. The existing 100-odd
assertions in `lib/avatar.test.ts` all passed against the old code because they
injected a `fetchImpl`, so the transport never resolved anything and the gap was
invisible to them.

Fixed in `lib/avatar.ts` by not using `fetch` for the upstream hop:

- `pinPublicHost` resolves the hostname once through `dns.lookup` with `all: true`
  and rejects the whole name if **any** answer is not public, or if resolution
  fails, or if there are no answers. A name with one public and one loopback answer
  is refused, because the connection layer picks for itself.
- `fetchPinnedImage` issues the request with `node:http`/`node:https` and a
  `lookup` callback that returns only those already-checked addresses. The socket
  therefore cannot reach an address that was not judged. TLS still gets
  `servername` from the URL hostname, so certificate validation is unchanged.
- The redirect loop calls `pinPublicHost` again per hop, so a redirect to a
  rebinding name is caught at that hop.

`fetchPublicImage` keeps its `fetchImpl` seam for tests and keeps its signature;
only the default transport changed. A transport failure or an over-cap body now
rejects rather than returning null, matching what the old `fetch` path did, so the
route's 502 branch still fires.

Three honest limits.

The response is buffered up to `MAX_UPSTREAM_BYTES` (8 MiB) before the route
applies its own 512 KiB check, where `fetch` streamed. That is more memory held
for a hostile upstream than before. It is capped and the cap is a named export
rather than a literal, so it can be lowered without hunting.

`pinPublicHost` makes the fetch DNS-dependent. A hostname that resolves only
inside the network now fails the fetch rather than reaching it. That is the
intended direction, but it is a behaviour change for any avatar source relying on
split-horizon DNS. In practice the only two sources are the HCA OAuth avatar and
`cachet.dunkirk.sh`, both public names.

`servername` is only set for a non-literal hostname, because Node rejects an IP
address there outright and an `https://8.8.8.8/...` avatar URL would have thrown
before reaching the network. The certificate is still validated against whatever
the URL host is, IP or not, so this is the same check `fetch` performed.

Verified with `lib/avatar.test.ts`: a public name with a loopback second answer,
a name pointing at the metadata address, RFC1918 and unique-local v6 in every
spelling, DNS failure and an empty answer set are all refused; a literal IP is
judged without asking DNS; and `fetchPinnedImage` against a hostname that does not
resolve at all (`pinned.invalid`) still reaches the pinned address, which is the
property the old code did not have.

---

## 13. Resolved: the `TODO(owner)` in the avatar auth-coverage entry

The question was whether any PII-bearing avatar source can be pointed at
`/api/avatar`. Answered rather than deferred: it cannot, and there is now a test
that says so instead of a comment.

The chain is short and closed. The route reads exactly two columns from `User`,
`image` and `slackId`. `resolveAvatarSource` is `user.image ?? slackAvatarUrl(...)`,
and `slackAvatarUrl` builds a URL from a fixed public host and an encoded Slack id,
never from stored user data. `User.image` is written in one place, `auth.ts`, from
the HCA OAuth profile's `avatar` or `picture`. Nothing in the avatar path can
reach `photoUrl`, which is the recipient-photo column and lives on `Recipient`,
encrypted, with its own retention scrub.

`tests/api-auth-coverage.test.ts` now asserts all of that: the exact User select,
the exact `resolveAvatarSource` expression, that `slack-avatar.ts` builds only
from `CACHET_BASE`, that every `image:` write in `auth.ts` comes from
`p.avatar`, `p.picture` or `user.image`, and that no PII-bearing image field name
appears in any of the three files. There is also a general assertion that no
`KNOWN_PUBLIC` entry carries a TODO, so the next comment nobody reads fails a
test instead of sitting there.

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