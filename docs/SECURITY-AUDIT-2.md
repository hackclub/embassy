# Security audit 2

**Date:** 2026-10-05
**Scope:** working tree as of `c0061d0` plus uncommitted work in `app/`, `lib/`,
`components/`, `prisma/`, `scripts/`, `.github/`, `next.config.ts`, `auth.ts`,
`proxy.ts`.
**Method:** read-only. One file written, this one. Nothing in `app/`, `lib/` or
`prisma/` was modified.

This is a second pass. `SECURITY_AUDIT_OWASP_2025.md` is dated 2026-10-04 and
much of the tree has moved since. I read that report first and used it as a
floor, not as a substitute for reading the code. Where a finding from it is
still present I say so rather than rewriting it. Where it is fixed I confirm it
and move on.

`docs/FINDINGS.md` is the live register and has moved since this audit was
written: items 7, 8, 12 and 13 are resolved, item 11 is partly resolved. Where
this document names an item by number, check the register before acting on it.

---

## What is genuinely different from last time

The core is much better than the 2026-10-04 report describes, and I want to be
clear about that before the findings, because the previous report's tone invited
the opposite conclusion.

- **Every mutating server action now re-checks authorization itself.** I walked
  all 59 exported actions in `app/actions/*.ts` and
  `app/(admin)/admin/orders/[id]/actions.ts` looking for one that trusts the page
  that rendered its form. There is not one. The fourteen `*ActionDirect`
  wrappers in `app/actions/recipient.ts` are the only "unguarded" hits and they
  delegate on the first line to a guarded sibling. This was the highest-value
  thing to check and it came back clean.
- **The rate limiter now fails closed.** `lib/rate-limit.ts:126-129` falls back
  to an in-process counter instead of allowing the request. `failOpen` is
  opt-in and no entry in `RATE_LIMITS` sets it. Previous finding 1.1 is fixed.
- **Redis has timeouts.** `lib/redis.ts:14-16` sets `commandTimeout`,
  `connectTimeout` and `enableOfflineQueue: false`. That removed the hang
  amplifier.
- **The Ari webhook body is capped before verification.**
  `app/api/webhooks/ari/route.ts:250` reads through `readBodyWithLimit` at
  256 KiB, and `lib/http.ts:53-89` counts the stream chunk by chunk with a
  `reader.cancel()` in the catch. Previous finding 1.2 is fixed.
- **Recipient tokens expire.** `lib/recipient-token.ts:8` sets a 90 day TTL,
  `:25-32` writes `recipientTokenExpiresAt`, and `:39-46` refuses a row past it.
  Previous finding 1.4 is fixed, and the shop purchase path
  (`app/actions/me.ts:802-808`) writes the expiry by hand rather than through
  `storeRecipientToken` for a documented reason.
- **`PII_ENCRYPTION_KEY` is required when PII is in use.**
  `lib/env.ts` fails startup if it is missing while
  `FEATURE_RECIPIENT` is on or a Hackatime client id is present.
  Previous finding 1.5's "optional key" half is fixed. The silent-plaintext half
  is not; see finding 5.
- **The dev bypass no longer trusts a client header.**
  `lib/org.ts:52-66` reads `AUTH_URL` from the environment, not `Host`, and
  `lib/bypass.ts:37` defaults `bypassRole()` to `PARTICIPANT` rather than
  `SUPERADMIN`. Previous finding 1.6 is fixed twice over.
- **`set-superadmin.ts` requires `--email` and `--yes`,** refuses to run against
  `NODE_ENV=production` without `FORCE_SUPERADMIN=1`, prints the resolved
  target, and writes a `ROLE_CHANGED` audit row. Previous finding 2.5 is fixed.
- **The Lapse callback bound identity before it was removed.**
  `app/api/lapse/callback/route.ts` compared the Slack id on both sides and
  failed closed when either was empty. The route and the Lapse link are gone
  now (20261010000000_drop_lapse), so finding 2.6 is retired rather than fixed.
- **Session revocation is real.** `auth.ts:111-152` puts a per-session `jti` in a
  Redis denylist on sign-out, and `auth.ts:292-295` returns `null` for a revoked
  one. Previous finding 2.7's "no server-side revocation" is fixed. See
  finding 6 for the remaining gap.
- **Every admin page has its own guard.** All twenty-two pages under
  `app/(admin)/` call `requireAdminPage()` or `requireSuperadminPage()`
  (`lib/guards.ts:16-22`). `/admin` and `/admin/raffle` specifically, which the
  previous report named, now do. Previous finding 3.1 is fixed.
- **CI is in good shape.** SHA-pinned actions in all five workflows,
  `permissions: contents: read` everywhere, `detect-secrets==1.5.0` pinned, and
  `scripts/sca-gate.ts` wired into `ci.yml` as a real gate. Previous finding 1.7
  is fixed.
- **`AUTH_SECRET=""` in `.env.example`** and `lib/env.ts:20-42` rejects empty,
  placeholder and under-32-byte values. Previous finding 0.1 is fixed.
- **`next` is `16.3.8`,** past the advisory. Previous finding 0.2 is fixed.
- **`isSameOrigin` gates the forwarded host** behind `isTrustedProxy()`
  (`lib/same-origin.ts:11-12`). Previous finding 3.4 is fixed.
- **`fetchWithTimeout` exists and is used** across the outbound call sites the
  previous report listed. `lib/unified.ts:284` is the one holdout, see finding 9.
- **PII in logs is handled.** `lib/logger.ts:5-23` redacts the PII field names,
  `lib/audit.ts:14-45` hashes anything email-shaped in both structured values
  and free text, and `lib/sentry-redaction.ts` is wired into all four Sentry
  hooks (`lib/sentry.ts:19-22`). Previous finding 3.9's pino row is fixed.
- **CSV formula injection has one shared implementation.**
  `lib/csv.ts:1-14` guards `=+-@` and both exporters use it. Previous finding
  3.7 is fixed.
- **No raw SQL interpolation anywhere.** All 17 raw call sites use tagged
  templates or `$1..$n`. I checked each one; the three `$queryRawUnsafe`/
  `$executeRawUnsafe` sites in `lib/recipient-token.ts:26,39` and
  `app/actions/me.ts:802` are all fully parameterised. No injection.
- **The Ari webhook HMAC is correct.** I read
  `node_modules/@hackclub/ari/dist/webhooks.js` and `crypto.js` against the
  description in the brief. Raw body is read before parsing (`:97` of
  `webhooks.js` does `await request.arrayBuffer()`), the signature is
  `HMAC-SHA256` over `` `${timestamp}.${deliveryId}.` `` plus the raw bytes,
  compared with `crypto.subtle.verify` (constant time, `:38-45` of `crypto.js`),
  the window is 300 seconds either side, and a duplicate delivery id is caught
  by `ariWebhookDelivery.createMany({skipDuplicates})` on the primary key inside
  the same transaction as the award (`route.ts:44-47`). A replay inside the
  window is a no-op. Identity is bound by `submission.ariSubmissionId !== event.id`
  throwing (`:56-58`). No finding here.

Findings 3.4, 3.5, 3.6 and 3.8 of the previous report are addressed too:
outbound timeouts are in, `isSameOrigin` is proxy-gated, and the raw-exception-
to-user paths at `app/actions/submissions.ts:196-206` and
`app/actions/raffle.ts:33-34` now log and return fixed copy. The double-dip
tri-state (3.8) is still `[]` on an unreachable feed, but the impact changed:
see finding 11.

---

## Findings, ranked by exploitability

### 1. Admin order read paths are not org-scoped, and one of them decrypts nothing but still leaks across orgs

**File and line, as they are now:**
`app/(admin)/admin/orders/page.tsx:11-29`, `app/(admin)/admin/orders/[id]/page.tsx:87-113`,
`app/(admin)/admin/yswses/[id]/page.tsx:60-92`

**Severity: Medium.** Cross-tenant read of recipient email addresses, order
notes, and the full event history of orders belonging to orgs the caller has no
membership in. An ADMIN-tier account is enough.

**This is the previous report's finding 3.2, still present.** The PII tier was
fixed, the scoping was not. `hasPIIAccess` now correctly withholds
`recipientName` and the decrypted tracking token from ADMIN
(`orders/page.tsx:16`, `[id]/page.tsx:119-121`), so this is no longer the PII
disclosure the old report described. It is still a scoping bug, and it is
still the one place where the read and write models disagree.

**The asymmetry, stated plainly.** Every write to an order is org-scoped.
`app/(admin)/admin/orders/[id]/actions.ts:18-25` defines `requireOrderAccess`,
which refuses unless the caller is SUPERADMIN or an `OrgMember` of the order's
org, and all three actions call it (`:56`, `:177`, `:263`). No read does the
equivalent.

**Exploitation path, from a low-privilege attacker:**

1. An attacker is an ADMIN. ADMIN is not a high bar: it is one rung above
   ORGANIZER, and any ADMIN can grant ORGANIZER to anyone via
   `app/actions/admin.ts:35-131` (`addOrganizerAction`, which is itself only
   ADMIN-gated at `:41-43`). The same action creates the `Org` and the `YSWS`
   and the API key, so an ADMIN who wants a target org simply registers it and
   adds the target's organizer email as `OWNER`. But they do not even need that.
2. Sign in. Navigate to `/admin/orders`. `orders/page.tsx:12` runs
   `prisma.passportOrder.findMany({orderBy: {createdAt: "desc"}, select: {...}})`
   with **no `where` clause at all**. Every order in every org is listed, with
   its `recipientEmail`, `currentState`, `status`, `createdAt` and the owning
   org and YSWS names (`:17-22`).
3. Pick any order id and open `/admin/orders/<id>`. `[id]/page.tsx:87` does
   `prisma.passportOrder.findUnique({where: {id}})` with no org predicate. The
   page renders `order.recipientEmail` unmasked (`:281`), the free-text `note`
   (`:198-208`), the shipment table with carrier and tracking number
   (`:361-387`), and the entire `orderEvent` feed including actor ids and
   descriptions (`:393-446`).
4. The same is true of `/admin/yswses/<id>`: `yswses/[id]/page.tsx:60` does
   `findUnique({where: {id}})` and includes 20 orders with their
   `recipientEmail` (`:77-90`).
5. Impact: an organizer-run YSWS learns which makers at *other* YSWSes ordered
   passports, their email addresses, what an organizer wrote in the order note
   (which is where "please confirm the recipient is a student" style free text
   ends up), and the courier tracking numbers. That is a cross-programme
   disclosure of a programme's entire recipient list, reachable by any account
   an existing admin was ever careless enough to promote, and reachable without
   that if `SUPERADMIN_EMAILS` contains a shared or compromised address.

**Why this is a finding and not a smell:** the path is concrete and the data
class is real. The code itself already treats org membership as the write
boundary, so the absence on the read side is an omission rather than a policy.

**Fix.** Apply `requireOrderAccess` (or an equivalent read predicate) on all
three pages, and scope the list query the way
`app/(admin)/admin/batches/page.tsx:12-13` already does via `orgScopeFor`. The
`orgScopeFor` helper is in `lib/order-batches.ts:88-100` and returns `null` for
SUPERADMIN, which is the right shape for this.

---

### 2. `SUPERADMIN_EMAILS` grants SUPERADMIN to any account whose email matches, and it is checked before the database role

**File and line, as they are now:** `lib/org.ts:42-50` and `lib/org.ts:125-145`

**Severity: Medium, conditional on deployment configuration.** One env var
entry is a permanent, invisible, unaudited-at-the-time-of-use SUPERADMIN grant
that survives every role-management control in the app.

```ts
// lib/org.ts:125-126
const email = user.email?.toLowerCase().trim();
if (email && SUPERADMIN_EMAILS.includes(email) && role === "PARTICIPANT") {
```

Three properties combine badly.

1. It fires for a `PARTICIPANT`, which is the default role
   (`prisma/schema.prisma:80`). So the moment such an account exists, it is
   SUPERADMIN.
2. The check reads `user.email` from the session, not from the database. The
   session email is written from the HCA profile at `auth.ts:48-51`, and
   `auth.ts:392-393` sets `emailVerified` on the same sign-in when
   `p.email_verified === true`. So the email is HCA's, and it is current.
3. `setRoleAction` (`app/actions/admin.ts:138-203`) is the app's role control,
   and it cannot see this. `:167-182` reads `target.role` from the database,
   where the row still says `PARTICIPANT`, and `:184-187` writes to the database
   row, which changes nothing about the env-var path. The last-superadmin guard
   at `:173-175` counts database rows and will not count an env-var superadmin,
   so the guard can be satisfied while the real superadmin count is one lower
   than the guard believes.

**Exploitation path, from an unauthenticated attacker:**

1. Attacker knows a listed address. `.env.example:20` ships
   `SUPERADMIN_EMAILS="admin@example.com,superadmin@example.com"`, so a
   deployment that copies the example and does not edit the line has two
   publicly-known addresses in its superadmin list. Whether HCA will issue an
   identity for `admin@example.com` is outside this repo, and that is the
   uncertainty in the severity.
2. Attacker registers or controls an HCA identity at that address. That is an
   ordinary self-service sign-up; no existing credential is needed.
3. Attacker signs in at `embassy.hackclub.com`. `auth.ts:174-195` creates the
   user row with `role` at its `PARTICIPANT` default.
4. Any page read calls `getCurrentUserWithRole()`, which hits
   `lib/org.ts:126`, matches, and returns `role: "SUPERADMIN"` (`:144`).
   `hasPIIAccess` (`lib/org.ts:20-22`) is SUPERADMIN-only, so the attacker now
   also holds every decrypted address, date of birth, emergency contact and
   photo, plus the recipient tracking token on every order
   (`app/(admin)/admin/orders/[id]/page.tsx:119-121`).
5. The escalation is audited, which is the one thing in its favour:
   `lib/org.ts:133-142` writes a `ROLE_ESCALATED_VIA_ENV` row, once per user id
   per process (`:107`, `:128`). So an incident responder reading the audit log
   will see it. They will see it *after* the fact.

**Fix.** Two changes, either alone insufficient. Require the database row to
already carry the role rather than inferring it from an env list, or drop the
mechanism and use `setRoleAction`. And if the env list stays, make it fail
closed on an empty or example-shaped value in `lib/env.ts` the way
`AUTH_SECRET` now is, and make `setRoleAction` aware of it so the
last-superadmin guard counts the same population it protects.

---

### 3. The recipient email step lets a token holder redirect every later email for the order to an address they choose

**File and line, as they are now:** `app/actions/recipient.ts:113-153`, and
`lib/services/email.service.ts:226-318`

**Severity: Medium.** Unauthenticated (bearer-token) write to the
`recipientEmail` column of an order, with no rate limit beyond 20/min per IP
(`RATE_LIMITS.recipient`, `lib/rate-limit.ts:163`), and the new value becomes
the destination of the shipped, delivered and details emails.

**The step.** `submitRecipientEmailAction` is reachable by anyone holding the
64-hex token in the URL, because `validateToken` (`:50-71`) authorises on the
token alone. It then does:

```ts
// app/actions/recipient.ts:130-139
const newEmail = parsed.data.recipientEmail.toLowerCase().trim();
await prisma.passportRecipient.upsert({ ... update: { email: newEmail } });
await prisma.passportOrder.update({
  where: { id: order.id },
  data: { recipientEmail: newEmail },
});
```

`order.recipientEmail` is what `deliverOrderEmail` sends to
(`lib/services/email.service.ts:241`, `:304-311`). So the step is doing what it
says. The problem is that it is the *only* thing standing between a leaked token
and a redirected notification channel, and the token is the sole authorization
for a page that renders the recipient's home address.

**Exploitation path, from an unauthenticated attacker:**

1. Attacker obtains a `/recipient/<token>` or `/track/<token>` URL. The threat
   model in this repo already accepts that these leak: they travel in email,
   get pasted into chat, and sit in browser history and proxy logs. The code
   says so at `app/track/[token]/page.tsx:133-136`.
2. Attacker POSTs the email step with `recipientEmail` set to an address they
   control. No session, no second factor, nothing but the token.
3. `passportOrder.recipientEmail` is now the attacker's address.
4. When an admin ships the order, `createShipmentAction` fires
   `deliverOrderEmail(orderId, "shipped")`
   (`app/(admin)/admin/orders/[id]/actions.ts:335`), and when the recipient
   completes review, `submitRecipientReviewAction` fires
   `deliverOrderEmail(order.id, "details")` (`app/actions/recipient.ts:350`).
   Both go to the attacker's inbox, and both carry
   `generateShippedEmail`'s tracking link and `generateDetailsReceivedEmail`'s
   `/track/<token>` link (`lib/services/email.service.ts:164`, `:131`).
5. Impact: notification redirection plus a copy of the tracking link delivered to
   a third party. The address, date of birth, emergency contact and photo
   themselves are already reachable by the token holder, so this is not an
   escalation of the PII exposure. It is a durable, silent, attacker-controlled
   re-pointing of the order's only remaining contact channel, on an order a
   fulfilment team is about to post a physical passport to.

**Why Medium and not High:** the token holder can already read everything on
the recipient page. This widens the *blast radius of a leaked token* from "read
this recipient's details" to "receive all future mail about this order and
learn when it ships", and it survives the token being rotated, because the
attacker's address is now in the order row, not derived from the token.

**Fix.** Send the email change to the address being replaced as well as the new
one, with the token as the only proof of authorisation, and say plainly in the
copy that the previous address no longer receives updates. Or gate the change
on a confirmation from the old address when one exists. The 90 day token TTL
(`lib/recipient-token.ts:8`) already bounds the window; this is about what a
token holder can change while they hold it.

---

### 4. `admin-bypass` upserts a SUPERADMIN row keyed on a fixed id, so a staging deployment carries a permanent god-mode account

**File and line, as they are now:** `lib/org.ts:88-100`, `lib/bypass.ts:1-7`

**Severity: Low, conditional on deployment configuration.** The previous
report's finding 1.6 was about a client-supplied `Host` header and is fixed.
This is what remains.

```ts
// lib/org.ts:88-99
if (isAuthBypassEnabled() && isLocalDeployment()) {
  await prisma.user.upsert({
    where: { id: BYPASS_USER.id },
    update: { role: bypassRole() },
    create: { id: BYPASS_USER.id, name: ..., email: ..., role: bypassRole() },
  });
  return BYPASS_USER;
}
```

`isAuthBypassEnabled()` hard-refuses in production
(`lib/bypass.ts:12`), and `bypassRole()` now defaults to `PARTICIPANT`
(`:37`), and `isLocalDeployment()` reads `AUTH_URL` from the environment rather
than a header (`lib/org.ts:52-66`). All three of the previous report's points
are addressed. What is left:

- The upsert **writes to the database**. A preview or staging deployment with
  `ADMIN_BYPASS=true` creates a row with id `cmu5z5we60000lbgqogqg2cxe` and
  gives it whatever `ADMIN_BYPASS_ROLE` says. If that deployment's database is
  ever restored into production, or shares one, the row is already there.
- `isBypassUser` (`lib/bypass.ts:24-26`) is then consulted in authorisation
  decisions that bypass org scoping:
  `lib/ysws-context.ts:50-52` grants every org to the bypass user,
  `lib/order-batches.ts:92-94` returns `null` scope (meaning all orgs), and
  `app/(admin)/admin/orders/[id]/actions.ts:19` skips `requireOrderAccess`
  entirely. So when the flag is on, that one account has unrestricted org scope
  in three independent places, by design.
- `lib/env.ts:174-179` refuses `ADMIN_BYPASS` in production, but only if
  `assertEnv()` runs, which is only from `instrumentation.ts:4`. That is the
  right place and it does run, so this is a defence-in-depth note rather than a
  gap.

**Path:** requires a non-production deployment with the flag on, which is a
deliberate act by whoever configured it. Then anyone who can reach that host
gets an unauthenticated session (`proxy.ts:60` skips the session gate entirely
when the bypass is on) with role `ADMIN_BYPASS_ROLE` and unrestricted org scope.
No unauthenticated path to production exists.

**Fix.** Do not upsert. Return an in-memory user object, exactly as
`getCurrentUserImpl` already does for the rest of its callers. The row buys
nothing, since nothing reads it back, and it is the only part of the bypass
that touches persistent state.

---

### 5. `decryptPII` returns an unencrypted value as-is, and the encryption key can be absent in a non-production boot

**File and line, as they are now:** `lib/encryption.ts:54-89`,
`lib/encryption.ts:155-161`, `lib/env.ts:280-290`

**Severity: Low.** Two halves. The "key is optional" half of the previous
report's finding 1.5 is fixed by `lib/env.ts:224-232`. The "silently degrades to
cleartext" half is not.

```ts
// lib/encryption.ts:81-88
if (!legacyPlaintextReads.has(ciphertext)) {
  legacyPlaintextReads.add(ciphertext);
  logger.error({ length: ciphertext.length }, "pii_legacy_plaintext_read: ...");
}
return ciphertext;
```

A value that is not a `v1:` envelope and not a two-part legacy envelope is
returned **unmodified** and treated as the plaintext. That is deliberate (the
comment at `:82` says it is for pre-encryption rows) and it is now loud, which
it was not before. But it is still a silent-shaped failure: the caller cannot
distinguish "decrypted" from "this was never encrypted" from the return value,
and `decryptPIIFields` (`:105-125`) nulls the field on a genuine decrypt error
while passing a plaintext through unchanged. Two different failures, two
different downstream shapes, one function.

Separately, `getEncryptionKeyBase64` (`:3-11`) throws when the key is absent,
which is correct, but `assertEnv` (`lib/env.ts:280-290`) only throws in
production. A staging or preview boot with `FEATURE_RECIPIENT=true` and no
`PII_ENCRYPTION_KEY` warns and continues, and the first encrypt call throws at
runtime rather than at boot.

**Path.** Requires either a legacy plaintext row, which is a one-time migration
state that `scripts/backfill-user-pii.ts` exists to clear, or a
non-production deployment with the key unset. No unauthenticated path to the
impact in production.

**Fix.** Make the version mandatory on read. Replace the two-part legacy
envelope path and the plaintext passthrough with a throw, and have
`decryptPIIFields` decide per field what a null means. Migrate the legacy rows
with the script that already exists, then delete the branches. Also make
`assertEnv` throw on a missing `PII_ENCRYPTION_KEY` in any environment where
`FEATURE_RECIPIENT` is not explicitly `false`, not only in production.

---

### 6. Sign-out revocation depends on Redis, and its failure path is a deny

**File and line, as they are now:** `auth.ts:122-152`

**Severity: Low.** A stolen session cookie is valid for up to 30 days after the
victim signs out, if Redis was unreachable at the moment of sign-out or at any
moment during the stolen cookie's use.

```ts
// auth.ts:143-151, isSessionRevoked
} catch (e) {
  authLogger.error({ ... }, "session_revocation_check_failed");
  return false;
}
```

Same shape in `revokeSession` (`:131-138`): a Redis failure returns `false`,
and the sign-out audit row at `auth.ts:420-431` records it as
`sessionRevoked: false` (`:427-429`). So the degradation is recorded, which is
right, and the request is allowed, which is the wrong way round for a
revocation check.

`JWT_MAX_AGE_DAYS` is 30 (`lib/constants.ts:12`), so that is the exposure
window. The mitigating factor is that Redis being down also degrades every rate
limit, and the app refuses to boot in production without `REDIS_URL`
(`lib/env.ts:244-253`).

**Path.** Requires a Redis outage, which is a coincidence, not something the
attacker arranges. Not independently exploitable.

**Fix.** `isSessionRevoked` should return `true` on error, which denies the
session rather than allowing it. That inverts a Redis blip from "revocation
silently stops working" to "every session 401s for the duration", which is the
correct trade for a control whose whole job is to refuse. Log it loudly and
alert on it.

---

### 7. The avatar proxy's host filter accepts names that resolve to private space, and the check is on the name rather than the connection

**File and line, as they are now:** `lib/avatar.ts:91-121`, called from
`app/api/avatar/[userId]/[rev]/route.ts:78` and `:86`

**Severity: Low.** This is `docs/FINDINGS.md` finding 3, still open. I am
restating it because the task asked me to look for anything worse, and there is
something adjacent that is not in that file.

`isPubliclyFetchableHost` is thorough on literal addresses. I ran its logic
over a set of spellings and it correctly refuses `::ffff:127.0.0.1`,
`169.254.169.254`, `fd00::1`, `fe80::1`, `::1`, `0.0.0.0`, and the
decimal (`2130706433`), octal (`0177.0.0.1`) and short (`127.1`) IPv4 forms,
because `new URL(...).hostname` normalises them before the parse
(`lib/avatar.ts:110-113`). That part is good work.

What it cannot do is decide where a name points. `metadata.google.internal`
returns `true` (verified by running the function). A hostname the attacker
controls, with a 1-second TTL and an A record pointing at `169.254.169.254`,
returns `true` on every call. This is DNS rebinding, and
`docs/FINDINGS.md:96-106` already records it, along with the four-hop redirect
cap, the 512 KiB cap, and the session gate, which together bound it to "a fetch
to an attacker-named host from inside the network".

**The adjacent thing, not in FINDINGS.md.** The redirect handling at
`lib/avatar.ts:152-167` calls `isFetchableImageUrl(target)` on the *initial*
URL and on each redirect hop, which is the right shape. But `resolveRedirect`
(`:171-178`) only checks `isHttpUrl`, so the per-hop re-validation at `:153` is
what stops a redirect into private space, and that check has the same
name-based blind spot. The four-hop cap limits how many times an attacker can
re-point, not whether the final hop lands somewhere public.

**Path.** An attacker sets their `User.image` to a rebinding hostname. HCA
supplies the avatar URL (`auth.ts:74`), so this needs either a maker who can
influence their own avatar URL at HCA, or a `User.image` that is not
HCA-controlled, which I did not find a path to in this repo. The next
condition is a session, because `proxy.ts:34-39` gates `/api/avatar` (it is not
in `PUBLIC_PATHS`), so an anonymous caller is redirected before the handler
runs. Then the attacker needs a victim to load the avatar URL, or to call it
themselves, which they can do. Impact is a GET from inside the deployment's
network against a host the attacker names, with the response discarded unless it
is an `image/*` under 512 KiB. No internal data returns to the attacker.

**Fix.** As `docs/FINDINGS.md` says: pin the resolved IP to the connection, or
route outbound fetches through an egress proxy. Failing that, resolve the
hostname once, check the resolved address, and connect to the address rather
than re-resolving.

---

### 8. `unlinkUser` clears the Hackatime link unconditionally, so the anti-double-dip ledger can be reset by the maker it is meant to constrain

**File and line, as they are now:** `lib/hackatime.ts:397-415`,
`app/api/hackatime/unlink/route.ts:24`

**Severity: Low.** This is the previous report's finding 2.3, still present. I
rank it Low rather than the Medium the previous report gave because the
escalation requires a second Hackatime account at the same verified email, and
whether Hackatime permits that is outside this repo. The previous report flagged
the same uncertainty.

`unlinkUser` (`:397-415`) sets `hackatimeUid`, `hackatimeLinkedAt` and
`hackatimeTokenEncrypted` to null in a transaction with no check for live or
credited submissions, no freeze, and no rate limit of its own beyond
`RATE_LIMITS.auth` at 20 per 15 minutes (`app/api/hackatime/unlink/route.ts:12`).
The overlap ledger keys on `[hackatimeSourceUid, hackatimeSourceProjects]`
(`lib/submission-accounting.ts:27-28`, `:31-43`), and
`assertSubmissionSourceAvailable` treats a row with a null source triple as a
legacy row that blocks a new one (`:44-66`). So unlinking and relinking a
*different* account under the same verified email yields a fresh
`hackatimeSourceUid`, and the ledger for that uid is empty.

**Path.** Maker submits against Hackatime A and is credited. Unlinks. Links
Hackatime B at the same verified email (`app/api/hackatime/callback/route.ts:70-74`
only requires that the Hackatime account's email list contains the user's, so
any Hackatime account registered to that address qualifies). Submits the same
hours again. The advisory lock at `lib/submission-accounting.ts:28` serialises
the two submissions but keys on the uid, so it does not collide.

**Fix.** Bind the ledger to the stable `hcaId` rather than the revocable
Hackatime uid, or freeze `hackatimeUid` once a submission referencing it has
been awarded credits. Both are in the previous report and neither is done.

---

### 9. The Unified code-URL preflight follows redirects with no hop cap and no host re-check

**File and line, as they are now:** `lib/unified.ts:268-309`

**Severity: Low.** The previous report's finding 3.5 listed `lib/unified.ts:165`
as missing an outbound timeout. That is now `fetchWithTimeout` at `:442` and
`lib/http.ts:43-44`. This is a different defect in the same neighbourhood, and
it is not in the previous report.

```ts
// lib/unified.ts:284-290
const res = await fetch(target, {
  method: isGitHub ? "GET" : "HEAD",
  redirect: "follow",
  signal: controller.signal,
  ...
});
```

`target` is the maker's `githubUrl` (`lib/unified.ts:565`), gated only by
`checkProjectUrl`, which validates the **submitted** URL's scheme and host
(`:42-82`, using `isPubliclyRoutableHost` at `:84-105`). The fetch then follows
redirects to anywhere, with no cap, and no re-check of the host it lands on.
`isPubliclyRoutableHost` has the same name-based blind spot as
`isPubliclyFetchableHost` and additionally accepts anything containing a dot
(`:104`), so `metadata.google.internal` and any rebinding name pass.

**Path.** A maker with a project sets `githubUrl` to a host they control that
returns a redirect to an internal address. When the submission is accepted and
`pushFinalSubmission` runs, either from the webhook
(`app/api/webhooks/ari/route.ts:231-232`) or from
`pushToUnifiedAction` (`app/actions/admin-projects.ts:271`), the preflight
follows it. The response body is not used, only the status: `:292-302` treats
404, 401 and 403 as failure and everything else as success. So the attacker
learns whether an internal address answered, and at what status. That is a
three-state oracle against the internal network, not data exfiltration.

**Fix.** `redirect: "manual"` and walk the chain, re-checking
`isPubliclyRoutableHost` on each hop with a hop cap, the way
`lib/avatar.ts:152-167` does for redirects. `checkCodeUrlPublic` already treats
any non-definitive answer as success (`:304-306`), so the cost of refusing more
is low.

---

### 10. An uploaded image is decoded by `sharp` and its declared type is taken from a header, but the byte ceiling and the pixel limit are both enforced before the decode

**File and line, as they are now:** `lib/image-upload.ts:12-63`,
`lib/image-upload-handler.ts:28-58`, `lib/r2.ts:60-85`

**Severity: Low (smell, reported for completeness).** The brief asked whether
`sharp` or any decoder is pointed at attacker-controlled bytes, and whether
content type and size are verified. Both are, and I could not construct an
exploitation path, so this is a smell rather than a finding. Recording what is
already right so it does not get undone.

- Size: `readImageBody` refuses a declared `content-length` over 5 MiB
  (`lib/image-upload.ts:13-16`), counts the stream against a hard ceiling
  (`:31`), pre-allocates a fixed `Buffer.allocUnsafe(MAX_IMAGE_BYTES)` rather
  than growing (`:19`), and has a 15 second read timeout with `reader.cancel()`
  (`:22-25`).
- Decode: `normalizeImage` sets `limitInputPixels: 20_000_000`, `failOn:
  "warning"`, `pages: 1` (`:49`), re-checks the decoded dimensions against the
  same limit (`:53`), allowlists the output format and rejects HEIF unless the
  compression is AV1 (`:51-52`), and applies a 10 second decode timeout (`:56`).
- Content type: the route requires an exact
  `application/octet-stream` match (`lib/image-upload-handler.ts:37`) rather
  than trusting a declared image type, and the bytes are sniffed by `sharp`
  itself. The recipient photo path does its own magic-byte check via
  `detectImageMime` (`app/actions/recipient.ts:239`, `lib/image-signature.ts:3`)
  and re-encodes to a data URL, so a polyglot never reaches a decoder as an
  image.
- Everything written to R2 goes through `normalizeImage`
  (`lib/r2.ts:70`) and is stored as `image/webp` (`:78`). The key is
  `prefix/userId/32-hex.webp` with both segments validated
  (`lib/r2.ts:67-72`).

Two smaller notes, neither exploitable. The quota is checked *after* auth on
this route (`lib/image-upload-handler.ts:33-44`), which is the reverse of every
other route, so an anonymous caller is redirected by the proxy before the quota
is consulted. And `lib/guards.ts` is not involved anywhere in the upload path,
because the handler is deliberately session-only with no role requirement
(`docs/FINDINGS.md:126-129` records the open question about whether a
`shop` prefix is appropriate for a `PARTICIPANT`; I did not resolve it and it
is out of scope for a security audit).

---

### 11. The double-dip check records a successful check when the upstream feed was unreachable

**File and line, as they are now:** `lib/double-dip.ts:67-95`,
`app/actions/admin-projects.ts:441-453`, `app/actions/submissions.ts:116-128`

**Severity: Low (was Medium).** This is the previous report's finding 3.8,
still present, but the blast radius is smaller than it was.

`loadYswsEntries` returns `[]` on a Redis miss, a non-2xx, an empty payload, or
a fetch throw (`:83-94`), and `findDoubleDip` returns `[]` for an empty feed
(`:111`). Both callers then write `doubleDipCheckedAt: new Date()` regardless:
`admin-projects.ts:451` and `submissions.ts:127`. An admin re-check therefore
stamps a fresh timestamp on a check that never ran.

What changed since the previous report: the users page now renders an explicit
warning for projects whose `doubleDipCheckedAt` is null
(`app/(admin)/admin/users/[id]/page.tsx:265-272`, "Re-check from the project
page before treating that as a clean result"), and
`buildUnifiedFields` refuses to ship a record that *has* a match
(`lib/unified.ts:380-392`), so the check gates the Unified handoff rather than
gating credits. A false negative here delays a Unified push; it does not pay
out. Hence Low.

**Path.** An admin clicks re-check while `ships.hackclub.com` is down. The row
reads as freshly verified. No attacker involvement; this is a correctness gap
in an admin control.

**Fix.** Return a tri-state from `findDoubleDip` and only write
`doubleDipCheckedAt` on `no_match`. The null-rendering work in
`users/[id]/page.tsx` is the right shape and should be extended to the failure
case.

---

### 12. The Ari fraud verdict never reaches the audit trail

**File and line, as they are now:** `app/api/webhooks/ari/route.ts:212-218`

**Severity: Low.** Previous report's finding 3.9, still present.

```ts
// route.ts:215-218
if (event.event === "review.fraud" && event.fraud.verdict === "failed") {
  console.warn(`[ari] fraud check failed for ${event.external_id}`);
}
return null;
```

`review.fraud` and `ship.updated` both return `null` from the transaction, so
`:222` skips `auditLog` entirely. A failed fraud check is a `console.warn` and
nothing else. The previous report's phrasing was that fraud verdicts never reach
the audit trail; that is accurate, and the impact is that a signal Ari is
explicitly sending us is only visible to whoever is tailing stdout.

**Path.** No attacker path. Ari sends a failed fraud verdict, an admin never
sees it in the panel, the fraud signal is lost. This is an alerting gap.

**Fix.** Return an audit object from the `review.fraud` branch the way
`review.approved` does at `:72-90`, with the verdict in `afterValue`. One
return value, no new mechanism.

**Status: fixed, 2026-10-09.** The branch now records the verdict on the
submission, returns a `SUBMISSION_FRAUD_FAILED` audit payload for a failed
verdict, and logs at `error` rather than `warn`. A failed verdict also raises
`ari-fraud-failed` on the admin attention panel and shows on the admin project
page, so it no longer depends on someone tailing stdout. The prescribed fix
grew slightly beyond "one return value" only because a stored verdict is
useless without somewhere to read it.

It still moves no money, deliberately. Ari runs the fraud check *before*
reviewers, so a failed verdict can arrive before credits were ever awarded on
that submission, and auto-reversing would take back credits from a maker who
was never paid. `docs/ARI-FRAUD.md` has the reasoning.

---

## Rate limiting: what still lacks it

The previous report's finding 1.1 is fixed, so this section is short. Enumerating
what I found missing, in the order the brief asked about.

**Routes with no rate limit at all:** `/api/health`, `/api/logout`,
`/api/uploads/mint` (`docs/API.md:199`). All three are correct: the first runs
`SELECT 1`, the second ends the caller's own session, the third returns an
unconditional 410 without reading a body (`app/api/uploads/mint/route.ts:1-7`).

**Server actions that move money, mail or PII and carry no rate limit:**

| Action | Line | What it costs |
| --- | --- | --- |
| `issuePassportAdminAction` | `app/actions/admin.ts:212-296` | Mints a physical good and sends real mail. No quota, unlike every other admin write. |
| `processEmailQueueAction` | `app/actions/admin.ts:419-433` | Drains the queue. ADMIN-only, so the blast radius is one admin, but it is also a `workflow_dispatch` target (`.github/workflows/email-queue.yml:6`) and a double-drain is the duplicate-send case below. |
| `exportBatchEmailsAction` | `app/actions/passport-batches.ts:184-238` | Bulk PII export, admin-gated and org-scoped, but unthrottled. It is audited (`:221-234`), which is the mitigation. |

`createOrderAction` and `issuePassportAction` (`app/actions/org.ts:23`, `:187`)
are the previous report's finding 2.2 and are **still unthrottled**. The
`POST /api/orders` path has a 30/min limit (`lib/rate-limit.ts:162`), so the
API route is bounded and the two server actions are not. An organizer session
can loop `createOrderAction` and each iteration mints an order and calls
`deliverOrderEmail` (`app/actions/org.ts:93`). The `@@unique([orderId, eventType])`
on `EmailDelivery` (`prisma/schema.prisma:402`) means the queue cannot double-
*record* a delivery, but nothing stops the loop.

**The email queue still has no claim step.** `lib/services/email.service.ts:71-77`
reads pending rows with a plain `findMany`, no `FOR UPDATE SKIP LOCKED`, no
conditional status transition. Two overlapping drains both send. The unique
constraint now on `EmailDelivery` (added since the previous report) means the
second `createEmailDelivery` throws rather than duplicating the row, so the
duplicate is a duplicate *email*, not a duplicate row. Previous report's finding
1.8, still present, and the constraint is a partial mitigation rather than a fix.

**The credit ceiling permits a million credits in one award.**
`docs/FINDINGS.md` finding 1, still open. `MAX_REVIEWABLE_HOURS` is `100_000`
(`lib/constants.ts:162`) and `CREDITS_PER_HOUR` is 10 (`:14`), so
`creditsForHours` (`lib/helpers.ts`) clamps to 1,000,000. The webhook has since
been hardened around it: `route.ts:98-127` now refuses an approval that carries
neither `approved_hours` nor `approved_minutes` on a submission that has been
through Ari, which closes the "figure-less approval" half. The ceiling itself
is unchanged and still does not bound anything. Requires the Ari signing secret
or an upstream bug, so Low, but it is recorded in `FINDINGS.md` and it is still
true.

---

## Dependencies

`bun audit` runs offline in this environment. One advisory:

```
braces@3.0.3
  high: braces vulnerable to stack-exhaustion denial of service through
  deeply nested patterns (<=3.0.3) - GHSA-vfj7-8cjw-p6xm
  via shadcn > fast-glob > micromatch > braces
       eslint-config-next > @next/eslint-plugin-next > fast-glob > micromatch > braces
```

Both paths are dev-only, reachable at lint time on glob patterns that come from
this repo, and 3.0.3 is the latest published version, so there is no upgrade
that closes it. `scripts/sca-gate.ts:16-28` records exactly that, with a
`reviewed` date of 2026-10-04 and a `scope` of `dev-only`, and the gate is wired
into `.github/workflows/ci.yml` as a hard step with an explicit warning in the
workflow not to wrap it in `|| true`. That is the right handling and I have
nothing to add.

`next` is pinned to `16.3.8` (`package.json:40`), past the advisory the previous
report flagged. `bun.lock` carries integrity hashes. `--frozen-lockfile` and
`--ignore-scripts` are in all four install steps. Nothing else outstanding.

---

## Headers and CSP

**`next.config.ts:6-13`** sets `X-Content-Type-Options`, `X-Frame-Options`,
`Referrer-Policy: same-origin`, `Permissions-Policy`, HSTS, and a
`frame-ancestors 'none'` CSP. The last one is overridden per-request by
`proxy.ts:78`, which is the fuller policy from `lib/security-headers.ts:18-32`.

**The full policy is not report-only, and it is not `unsafe-eval` in
production.** `lib/security-headers.ts:23` reads
`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
and `proxy.ts:47` passes `process.env.NODE_ENV === "development"` as `isDev`, so
`unsafe-eval` only exists in dev. There is no `'unsafe-inline'` in `script-src`
at all. The nonce is generated per request at `proxy.ts:44` and passed to the
app as a request header (`:54`), and `proxy.ts:79` sets
`Content-Security-Policy-Report-Only` to the same string, so violations are
reported and blocked.

**`style-src 'self' 'unsafe-inline'`** is present
(`lib/security-headers.ts:24`) and is not removable without a nonce threaded
through every inline style attribute, of which there are many
(`app/track/[token]/page.tsx:96`, for one). `unsafe-inline` in `style-src` is a
much smaller exposure than in `script-src`, since CSS cannot execute script in
any browser that matters. Recording it as a known trade rather than a finding.

**`img-src` includes `data:`** (`lib/security-headers.ts:25`), which the
recipient photo page needs, because the photo is rendered as a data URL from the
decrypted `photoUrl` (`app/(site)/recipient/[token]/page.tsx:100`, consumed at
`_components/RecipientStep.tsx:104-107`). Narrowing that would break the
feature. `data:` in `img-src` does not permit script execution.

**`connect-src` is `'self'` plus the Sentry origin** when
`NEXT_PUBLIC_SENTRY_DSN` is set (`:26`), and the Sentry origin is validated as
https with no userinfo (`lib/security-headers.ts:6-16`). `form-action` is
`'self' https://auth.hackclub.com` (`:30`), which is the one external
navigation the app performs. `object-src 'none'`, `base-uri 'self'`,
`frame-ancestors 'none'`.

One thing worth noting rather than fixing. `next.config.ts:70-77` attaches
`BASE_HEADERS` to `/:path*`, which includes `/api/*`, and `proxy.ts:78` then
sets a second `Content-Security-Policy` on the same response. Two CSP headers on
one response are enforced as an intersection, so the API responses carry both
`frame-ancestors 'none'` and the full policy. Harmless, and the API responses
are not documents, but it means the CSP is doing more work than it needs to.

---

## Secrets

Nothing in the repository. `.env` is present in the working tree, is mode
`0600`, and is untracked (`.gitignore:22-24`, confirmed by `git ls-files`).
`.env.example` holds no real value: `AUTH_SECRET=""`, `AUTH_URL` is a
deliberately invalid literal that `lib/env.ts:102` rejects, and every credential
is blank. CI secrets are at step level, never job level, and
`permissions: contents: read` is declared in all five workflows.
`bun audit` and `gitleaks` both pass. The previous report's finding 1.7 covered
this and it is fixed.

`SENTRY_AUTH_TOKEN` in `.env.example:39` is build-time only, and
`Dockerfile:33-34` takes it as a build arg, which is correct for a source-map
upload.

---

## What I could not verify

- **Whether HCA will issue an identity for `admin@example.com` or
  `superadmin@example.com`.** This is the difference between finding 2 being
  theoretical and being a live account takeover, and it is outside this repo.
- **Whether Hackatime permits two accounts at one verified email.** Same for
  finding 8.
- **Whether the RSC payload leaks server-component data to a client that should
  not have it.** The previous report flagged this for the layout-based auth
  check (its finding 3.1) and marked it unverified. It is moot now, because
  every admin page guards itself, so there is nothing behind the layout to leak.
- **`next-auth@5.0.0-beta.32` is a beta.** I read the installed
  `@auth/core` callback handler to confirm the sign-in event fires on every
  OAuth callback (`node_modules/@auth/core/lib/actions/callback/index.js:114`),
  which is what the `signOut` revocation and the `SUPERADMIN_EMAILS` escalation
  both depend on. That is one snapshot of one version, not a stability
  guarantee.
- **I did not run the test suite or a build.** `bun audit` was the only command
  I ran against the dependency tree. Everything else was reading source.
- **I did not attempt any exploitation against a live system,** per the brief.
  The avatar host filter and the Unified redirect handling were evaluated by
  running the filter functions over crafted inputs locally, not by sending
  requests anywhere.
- **`lib/env.ts:280-290` only throws in production,** so I could not test the
  startup guards without a production `NODE_ENV`. I read them instead. The
  `AUTH_SECRET`, `PII_ENCRYPTION_KEY`, `sslmode`, `rediss://`, `TRUST_PROXY`
  and `ADMIN_BYPASS` checks all read correctly against the code as written.

---

## Suggested order

Findings 1 and 2 are the two that reach real data from a low-privilege
account, and both are small changes. Number 1 is a `where` clause on three
queries. Number 2 is a decision about whether the env list should exist at all.

Finding 3 is the only one where an unauthenticated attacker writes durable
state, and the fix is a line of copy in an email template.

Findings 4 through 9 are all "the control is right and the failure path is
permissive" or "the check is on the name rather than the connection". None is
urgent. They are worth doing because they are cheap, not because they are
exploitable today.

The rate-limit gaps and the double-dip tri-state are correctness work with a
security consequence. The Ari fraud audit row is a two-line change that stops
losing a signal Ari is paying to send us.
