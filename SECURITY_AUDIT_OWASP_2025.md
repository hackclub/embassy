# OWASP Top 10:2025 Security Audit — `embassy`

**Date:** 2026-10-04
**Scope:** Full working tree (`app/`, `lib/`, `components/`, `prisma/`, `scripts/`, `.github/`, `Dockerfile`, `docker-compose.yml`, `flake.nix`, `next.config.ts`, `auth.ts`, `proxy.ts`)
**Method:** 10 independent read-only auditors, one per OWASP Top 10:2025 category. Findings below were **cross-verified by the orchestrator** where marked ✅. No files were modified.

---

## Executive summary

The codebase is **unusually well-built in its core invariants and weak at its edges**.

Every auditor independently credited the same money/credit primitives — per-user `pg_advisory_xact_lock`, conditional `updateMany` decrements that cannot go negative, compare-and-set state transitions, idempotent ledgers, in-transaction replay receipts, and an explicit *"cron never awards credits"* rule. Two auditors independently cleared the ARI webhook as correctly implemented (raw-body HMAC, constant-time, replay-guarded). `buyShopItemAction` (`app/actions/me.ts:606-694`) is named as the reference implementation that four other sites should be rewritten to match.

The real risk is concentrated in a small number of **cross-cutting defects** that recur across categories, plus a set of **design flaws at the edges** of an otherwise sound core.

| Category | Rating | Headline |
|---|---|---|
| A07 Authentication Failures | **High** | `.env.example` `AUTH_SECRET` passes validation → session forgery |
| A03 Software Supply Chain Failures | **High** | Critical CVE in `next@16.3.5`; no CI SCA gate |
| A09 Security Logging & Alerting Failures | **High** | Entire auth/alerting half is dark |
| A10 Mishandling of Exceptional Conditions | **High** | Fail-open limiter; no outbound fetch timeouts |
| A01 Broken Access Control | Medium | Role gate only in layout for 2 admin pages |
| A04 Cryptographic Failures | Medium | Optional PII key; silent plaintext fallback |
| A06 Insecure Design | Medium | Raffle odds buyable; unthrottled order→email relay |
| A08 Software or Data Integrity Failures | Medium | Email queue has no claim step |
| A02 Security Misconfiguration | Low | No TLS on PG/Redis; fail-open limiter |
| A05 Injection | Low | No SQL/command/XSS injection found |

---

## Priority 0 — Fix before or immediately after deploy

### 0.1 `.env.example` `AUTH_SECRET` passes startup validation → complete session forgery
**A07 · High · ✅ orchestrator-verified**

`AUTH_SECRET="generate-with-openssl-rand-base64-32"` (`.env.example:2`) is **36 characters**. `AUTH_SECRET: z.string().min(32)` (`lib/env.ts:9`) therefore accepts it, and `assertEnv()` boots cleanly. There is **no placeholder rejection anywhere in `lib/env.ts`**.

Every sibling secret has a guard — `lib/hackatime.ts:34` defines `const placeholder = (v) => !v || v.trim().toLowerCase() === "placeholder"` and `PII_ENCRYPTION_KEY` has a full `superRefine` validator directly below. The codebase has both patterns; neither was applied to the one secret guarding session integrity. `README.md:22` instructs `cp .env.example .env`.

Since `session.strategy: "jwt"` (`auth.ts:210`) makes the encrypted cookie the *only* auth factor, anyone who reads this repo can mint an `A256CBC-HS512` session token with `sub` = a superadmin's id. `getCurrentUserWithRole()` reads role from the DB by id, so a forged cookie is full SUPERADMIN.

**Fix:** Add a `superRefine` rejecting values matching `/^(generate|placeholder|changeme|secret)/i` and require ≥32 bytes of base64 entropy. Better: make `AUTH_SECRET` absent-and-fatal.

### 0.2 `next@16.3.5` — Critical RCE advisory (verified not currently reachable)
**A03 · Critical advisory / Low actual risk · ✅ orchestrator-verified**

`GHSA-vcvr-r3jv-pc5j` = **CVE-2026-94545**, CVSS 4.0 **9.5**, CWE-1395. Range `>=16.2.0 <16.3.6`; fixed in **16.3.6**. `package.json:36` pins `next` to exact `16.3.5`, so `bun audit fix` cannot move it.

**Reachability: none today.** ✅ Verified — zero `next/og`/`ImageResponse` references in first-party code, no `satori` or `@resvg` in `node_modules` (the Node rasterizer), no transitive consumer in `@sentry/nextjs`/`next-auth`, no SVG rendering in any route handler. The vulnerable `image-response.js` ships in the image but nothing invokes it.

**Treat as a latent landmine:** the first person to add an OG-image route inherits unauthenticated RCE with no dependency change to trigger it. Upgrade is one patch version.

**Fix:** Bump to `16.3.6`, regenerate `bun.lock`.

---

## Priority 1 — Cross-cutting defects (found by multiple independent auditors)

### 1.1 Rate limiter fails open on 13 of 16 controls
**A02 + A06 + A08 + A09 + A10 (5 auditors) · High · ✅ orchestrator-verified**

`lib/rate-limit.ts:90` — `allowed: config.failClosed !== true`. Only `waitlist`, `uploads`, `uploadUser` set `failClosed: true`.

A Redis blip simultaneously removes throttling from `auth` (20/15min), `orders`, `submit`, `shopBuy`, `adminWrite`, `keyRotation`, `recipient`, and `ariWebhook`. `lib/redis.ts:20-22` attaches an `error` listener specifically so failures reach this path. Two amplifiers:

- `lib/redis.ts:11` sets `maxRetriesPerRequest: 2` but **no `commandTimeout`/`connectTimeout`** → requests *hang* ~30s instead of failing fast (control bypass + connection-exhaustion DoS).
- `ariWebhook` failing open exposes the unbounded-body read in §1.2.

**Fix:** Invert the default to fail-closed (`failOpen?: boolean`), opt out only for read-only paths. Add `commandTimeout: 1000`, `connectTimeout: 2000`. Alert on `rate_limit_degraded`.

### 1.2 Unbounded request body read before HMAC verification on the public webhook
**A08 + A10 · Medium · ✅ verified in SDK source**

`app/api/webhooks/ari/route.ts:126` → `node_modules/@hackclub/ari/dist/webhooks.js:97` does `await request.arrayBuffer()` — the full body is materialised **before** `envelope()` checks `X-Ari-Signature`. Route handlers have no `bodySizeLimit`. Next.js' `serverActions.bodySizeLimit` does not apply.

**Fix:** Reject `content-length > 256KB` and stream with a hard byte ceiling — mirror `lib/image-upload.ts:14-46`, which already does this correctly.

### 1.3 Audit writes sit outside the mutation transaction
**A09 + A10 · Medium · ✅ orchestrator-verified**

`lib/audit.ts:41` — `auditLog(params)` has **no `tx` parameter**; it opens its own insert. Every high-value action follows this shape (`app/actions/admin.ts:184-198`):
```ts
await prisma.user.update({ where: { id: target.id }, data: { role: newRole } });  // commits
await auditLog({ action: "ROLE_CHANGED", ... });                               // separate insert
```
A crash between them yields a **committed privilege change with no audit row**. Non-idempotent consequence (`app/actions/admin.ts:350-374`): `adjustCredits` commits, `auditLog` throws → 500 → admin retries → **credits adjusted twice** (up to ±100k).

**Fix:** Add an `auditLog(params, tx?)` overload; move security-relevant mutations into `$transaction`.

### 1.4 Recipient tracking tokens never expire
**A04 + A01 · Medium · ✅ orchestrator-verified**

`lib/recipient-token.ts:12-40` — `findOrderIdByRecipientToken` is a pure SHA-256 hash lookup; there is no `expiresAt` column and no rotation. The token is the *sole* authorization for `app/(site)/recipient/[token]`, which renders decrypted address, date of birth, emergency contact, and the photo data-URL.

Only "expiry" is incidental: order state leaving `AWAITING_RECIPIENT_DETAILS`, or the 6-month retention sweep (`lib/services/retention.ts:26`). A mail-forwarded link is effectively a **permanent bearer URL for PII**, and it travels in a URL path (browser history, proxy logs, `Referer`).

**Fix:** Add `recipientTokenExpiresAt`, support rotation/revocation, rate-limit the two token page renders.

### 1.5 `decryptPII` silently returns plaintext; `PII_ENCRYPTION_KEY` is optional
**A04 + A08 + A10 · Medium · ✅ orchestrator-verified**

```ts
// lib/encryption.ts:51-53
const [ivB64, dataB64] = ciphertext.split(":");
// non-envelope values are legacy plaintext from before encryption
if (!ivB64 || !dataB64) return ciphertext;
```
`PII_ENCRYPTION_KEY` defaults to `""` and `lib/env.ts:21-38` **returns early on empty** — so production boots without it. `lib/hackatime.ts:301-303` actively depends on the fallback (`accessToken = plain || stored`). A rotation or misconfiguration **degrades to cleartext rather than failing loudly**, and nothing counts the remaining legacy rows.

**Fix:** Require the key when any PII feature is enabled; replace the fallback with a versioned envelope (`v1:<iv>:<ct>`) that *throws* on unversioned values; migrate legacy rows.

### 1.6 Dev auth bypass is gated on a client-supplied `Host` header
**A02 + A07 + A09 · Medium (conditional) · ✅ orchestrator-verified**

`lib/bypass.ts:14` correctly hard-refuses when `NODE_ENV === "production"`. But `isLocalRequest()` (`lib/org.ts:42-57`) decides locality from the inbound **`Host` header**, which the client controls. So any **staging/preview** deployment with `ADMIN_BYPASS=true` grants unauthenticated `SUPERADMIN` to anyone sending `Host: localhost` — and `bypassRole()` **defaults to `SUPERADMIN`**. The DB row is upserted on first request.

**Fix:** Drop the `SUPERADMIN` default (require explicit `ADMIN_BYPASS_ROLE`); add a non-spoofable per-developer token gate.

### 1.7 CI: unpinned actions, unpinned PyPI install, no `permissions:` block
**A03 + A08 · High (process) · ✅ orchestrator-verified**

- `.github/workflows/secret-scan.yml:50` — `pip install detect-secrets` (unpinned) on a `pull_request`-triggered job. Resolves the newest release at run time and executes its build hooks.
- `secret-scan.yml:36` — `gitleaks/gitleaks-action@v3` is a mutable tag and receives `GITLEAKS_LICENSE` + `GITHUB_TOKEN`. Five workflows pin actions to `@v2`/`@v3`/`@v4`; `secret-scan.yml:19` already demonstrates the correct pattern (trufflehog pinned to a SHA with a `# reviewed pin` comment).
- `ci.yml` has **no `permissions:` block** while running untrusted PR-authored test files. Only the `gitleaks` job declares one.
- **No SCA gate anywhere** — 9 advisories open, nothing fails a build.

**Fix:** SHA-pin every `uses:`; pin `detect-secrets==1.5.0`; add `permissions: {contents: read}` to all five workflows; add `bun audit --production` to CI.

### 1.8 Email queue has no claim step → duplicate sends of magic links
**A08 + A10 · Medium · ✅ orchestrator-verified**

`lib/services/email.service.ts:326-334` reads pending rows with plain `findMany` — **no claim, no `FOR UPDATE SKIP LOCKED`, no conditional status transition**. Two overlapping drains both send. `.github/workflows/email-queue.yml:6` fires on `cron: "7,37 * * * *"` *and* `workflow_dispatch`, and `processEmailQueueAction` is also an admin button with **no rate limit**.

This queue delivers `/track/<token>` and `/recipient/<token>` magic links, so a duplicate is both an integrity failure and **widened exposure of a bearer token**. No `@@unique([orderId, eventType])` on `EmailDelivery`.

**Fix:** Claim atomically with `updateMany({where: {id, status: {in: ["pending","failed"]}}, data: {status: "sending"}})`, skip when `count === 0`, add `SKIP LOCKED`, add the unique constraint.

---

## Priority 2 — Business-logic and design flaws

### 2.1 Raffle odds are buyable, and ticket weight has an unlocked race
**A06 (design) + A08 (integrity) · High · ✅ orchestrator-verified · composed finding**

Neither auditor saw the full chain alone:

1. `getRaffleEntries` (`lib/services/raffle.service.ts:34`) reads **every** `User` row with no filter and assigns `tickets: Math.max(current, 1)` — a **guaranteed ticket per account, floor of 1, regardless of work**.
2. No eligibility gate: no account-age cutoff, no "≥1 qualifying measured day", no per-identity dedup. 30 tickets cost 30 signups.
3. Meanwhile `app/actions/me.ts:153` (check) and `:233` (create) enforce "one Hackatime name per project" with **two unlocked statements, no transaction, no advisory lock** — while `prisma/schema.prisma:549` declares `@@index([hackatimeProjects], type: Gin)`, **non-unique**.
4. Consequence: one Hackatime name can back two projects → **double-counted `capturedSeconds`** (the code's own comment: "capturedSeconds is the only input to the leaderboard and raffle tickets").

The asymmetry is the tell: `lib/submission-accounting.ts:28-31` does exactly this correctly with `pg_advisory_xact_lock(hashtextextended(...))`. The pattern exists in the codebase and was omitted here.

**Fix:** Publish an explicit eligibility predicate (verified identity + ≥1 qualifying measured day + account-age cutoff); drop the `max(...,1)` floor or make zero-streak entries non-winning; dedup on immutable `hcaId`; freeze a signed roster at draw time. Take the advisory lock on the project path and add a GiST exclusion constraint.

### 2.2 Passport-order creation is an unthrottled, non-idempotent email relay
**A06 · High**

Three entry points mint a physical good and immediately send real mail: `createOrderAction` / `issuePassportAction` (`app/actions/org.ts` — **zero rate limiting**, unlike every other write action), `POST /api/orders` (30/min, fail-open), and `issuePassportAdminAction`. `recipientEmail` is attacker-chosen and unverified; `deliverOrderEmail` dedupes only `shipped`/`delivered`, never `created`. No per-YSWS allotment, no daily send ceiling.

Hold an organizer session → loop `POST /api/orders` with distinct recipients → unbounded orders injected into the real fulfilment pipeline plus unbounded outbound mail from the Hack Club domain (sender-reputation damage, provider suspension).

**Fix:** Model allotment as data (conditional decrement + partial unique index on `(yswsId, recipientUserId)`); accept an `Idempotency-Key`; require per-*actor* limits; hard daily ceiling in the email layer.

### 2.3 Anti-double-dip ledger is keyed on a user-revocable identity
**A06 · Medium**

The overlap key is `[hackatimeSourceUid, projectName]`. `unlinkUser` (`lib/hackatime.ts:311-323`) nulls `hackatimeUid` **unconditionally** — no check for live or credited submissions, no freeze, no rate limit. Re-linking only requires the same verified email.

Submit backed by Hackatime A → credits awarded → unlink → link Hackatime B (same email) → submit again. The `(uid, name)` ledger is empty for B; the same hours fund a second award.

**Fix:** Bind the ledger to the stable HCA `sub`; freeze `hackatimeUid` once credits are awarded; require fresh interactive re-auth before a source swap; rate-limit link/unlink.

### 2.4 Public token path mutates order state outside the state machine
**A06 · Medium**

`submitRecipientReviewAction` (`app/actions/recipient.ts:333-336`) does an **unconditional** `passportOrder.update` setting `currentState`/`status`. Both sibling writers use compare-and-set via `lib/services/order.service.ts:51-92`. If an organizer cancels/errors the order while the recipient clicks "review", the recipient's write **resurrects a terminal order** and records a fabricated `previousState`.

**Fix:** Make `updateOrderState` the single owner of every `currentState`/`status` write, including the public path; record `previousState` from the locked row.

### 2.5 `set-superadmin.ts` with no argument promotes the newest user
**A02 + A07 + A09 · High (operational) · ✅ orchestrator-verified**

`set-superadmin.ts:14` — `prisma.user.findFirst({ orderBy: { createdAt: "desc" } })`, then `data: { role: "SUPERADMIN" }`. Registration is open (any Hack Club member gets a `PARTICIPANT` row). No `--confirm`, no TTY prompt, **no audit row** — it bypasses `setRoleAction` entirely, including its last-superadmin guard and `ROLE_CHANGED` audit. Committed at the repo root, so it ships in the build context.

**Fix:** Require an explicit `--email`, abort when absent, require confirmation, route through `lib/audit.ts`.

### 2.6 Lapse callback omits the identity binding that Hackatime performs
**A07 · Medium**

`app/api/hackatime/callback/route.ts:49-54` requires the Hackatime account's verified email to match the session user (`email_mismatch` gate). `app/api/lapse/callback/route.ts:47-53` has **no equivalent** — `LapseMe` carries only `id`/`handle`/`displayName`, so it links whatever Lapse identity the current browser authorised to whatever account is currently authenticated.

On a shared device (or with a stale `state` cookie surviving logout — the cookie holds only `state`, no user binding), a Lapse identity binds to the wrong account.

**Fix:** Obtain a verified email from Lapse and apply the same gate; otherwise require explicit in-app confirmation naming the handle.

### 2.7 30-day self-contained JWT with no server-side revocation
**A07 · Medium**

`auth.ts:209` — `strategy: "jwt", maxAge: 30d`. `app/api/logout/route.ts:18` calls `signOut()`, which **only clears the browser cookie**. The `Session` table exists (`schema.prisma:164`) but is never written. No `sessionVersion`, `jti` denylist, or refresh.

A stolen cookie is valid for **up to 30 days after the user clicks "Log out"**. Role revocation *is* effective (re-read per request), which makes the gap easy to miss.

**Fix:** Switch to the database `session` strategy, or add `sessionVersion` to `User`, embed in the JWT, bump on logout/role change.

---

## Priority 3 — Authorization and hardening gaps

### 3.1 Role gate lives only in the layout for `/admin` and `/admin/raffle`
**A01 · Medium · ✅ orchestrator-verified (incl. framework docs)**

`app/(admin)/layout.tsx:70` **renders an "Admin access required" card instead of redirecting**. Next.js documents that this is not a security boundary (`node_modules/next/dist/docs/01-app/02-guides/authentication.md:1354`): *"a layout that hides or swaps them does not stop them from running or from appearing in the RSC Payload."*

Two pages have no check of their own:
- `app/(admin)/admin/page.tsx:8` — `await getCurrentUserWithRole();` **result discarded**
- `app/(admin)/admin/raffle/page.tsx:53` — **no role check at all**

Every sibling page does it correctly (`app/(admin)/admin/orders/page.tsx:9-10`).

**Fix:** Add the same check to both pages; introduce a `requireAdminPage()` DAL helper so no page can forget it. *(RSC payload readability needs verification on a running instance.)*

### 3.2 Admin order read paths are not org-scoped while every write is
**A01 · Medium**

`app/(admin)/admin/orders/page.tsx:14` lists **every order in every org**; `[id]/page.tsx:88` does `findUnique({ where: { id } })` then decrypts the tracking token (`:106`). But writes deliberately enforce org membership via `requireOrderAccess` (`app/(admin)/admin/orders/[id]/actions.ts:18`) and `lib/ysws-context.ts:156`.

An org-A admin can enumerate and open any order across orgs — IDOR on recipient PII and tracking links. Same at `app/(admin)/admin/yswses/[id]/page.tsx:61`.

**Fix:** Apply `requireOrderAccess` to the read paths; scope lists by org membership.

### 3.3 `allowDangerousEmailAccountLinking: true` guarded only by a runtime array check
**A07 · Medium**

`auth.ts:17` with a runtime assertion at `:105` that `providers.length === 1`. Confirmed in `node_modules/@auth/core/lib/actions/callback/handle-login.js`: when no account matches and no session exists, this signs the caller into the pre-existing account **with no challenge**. Adding a second provider silently converts every sign-in into an account-takeover oracle.

**Fix:** Delete the flag and implement explicit "sign in first, then link" keyed on `hcaId`; if retained, add a CI test asserting the invariant.

### 3.4 `isSameOrigin` trusts `X-Forwarded-Host` with no `TRUST_PROXY` check
**A02 + A07 · Low**

`lib/same-origin.ts:21` anchors on a caller-supplied header — unlike `lib/client-ip.ts:8`, which correctly gates XFF behind `isTrustedProxy()`. Not browser-reachable today (setting the header from JS triggers a preflight the app doesn't satisfy), but a live bypass for any non-browser client or if CORS is ever added.

**Fix:** Gate the forwarded read on `isTrustedProxy()`; fall back to `AUTH_URL`.

### 3.5 No outbound `fetch` timeouts
**A10 · High**

Missing `signal` at `lib/hackatime.ts:76,100,130,148,175,378`; `lib/lapse.ts:76,116,258`; `lib/airtable.ts:53,112`; `lib/unified.ts:165`; `lib/email/providers/{loops,mailpit}.ts`. Present correctly in `double-dip.ts`, `slack-avatar.ts`, `github.ts`, `r2.ts`.

`lib/unified.ts:165` is awaited **inside the ARI webhook's `on_event`**, so a hung Airtable POST stalls the response, Ari times out and redelivers — and the delivery receipt is already committed, so the redelivery is a **silent no-op reporting success while the handoff never happened**.

**Fix:** Shared `fetchWithTimeout(url, init, ms)` via `AbortSignal.timeout`; 5s for token exchanges, 10s for reads.

### 3.6 Raw upstream exception text surfaced to users
**A05 + A02 + A10 · Medium**

- `lib/ari.ts:226-228` → `app/actions/submissions.ts:196,232` — upstream exception truncated to 300 chars, written to DB, **rendered into a participant's UI**.
- `app/actions/raffle.ts:58` — `e.message` from a `prisma.raffleDraw`/`createRaffleDraw` try-block into admin form state; siblings correctly return a fixed string.
- `app/actions/batches.ts:55,75,101` — same shape.

**Fix:** Log via `logger.error` + `captureAPIError`; return fixed strings keyed off typed error codes. Never interpolate raw messages into responses.

### 3.7 CSV formula injection in one of two exporters
**A05 · Medium · ✅ orchestrator-verified divergence**

`app/actions/passport-batches.ts:197` `csvCell()` quotes for CSV *syntax* but does **not** neutralise leading `=`/`+`/`-`/`@`. Source is `recipientName` — a free-text 2–80 char field submitted by an **unauthenticated** tracking-token holder, landing in a CSV an **admin** opens in Excel. Legacy Excel DDE turns this into command execution.

The identical codebase gets it right one directory over — `app/(admin)/admin/shop/fulfillment/order-utils.ts:166-167` has the `=+-@` guard with an explanatory comment. The protection is accidental, not systemic.

**Fix:** Extract one shared `csvCell` into `lib/`; regression test `csvCell('=1+1')` starts with `'`.

### 3.8 Double-dip check that never ran is recorded as a completed clean check
**A10 · Medium**

`lib/double-dip.ts:83-105` returns `[]` when the feed is unreachable — indistinguishable from "no match". Writers then set `doubleDipCheckedAt` unconditionally, and `ProjectDetailForms.tsx:126-130` renders **"No match. Last checked 14:22:07."** A reviewer clears a fraud flag on a check that never executed.

**Fix:** Tri-state (`unknown|match|no_match`); only set the timestamp on success; render "Check unavailable".

### 3.9 Smaller verified items

| Item | Location |
|---|---|
| `GET /api/orders` returns a whole YSWS's orders, no `take`/cursor | `app/api/orders/route.ts:141-176` |
| `POST /api/orders` body read uncapped (`serverActions.bodySizeLimit` doesn't apply) | `app/api/orders/route.ts:54` |
| `batches.ts` order-ids array has no `.max()` and no rate limit | `app/actions/batches.ts:26` |
| `sync-ari` exits 0 even when every item fails | `scripts/sync-ari.ts:188` |
| `sync-ari` catch path bypasses the user lock, can reverse an awarded submission | `scripts/sync-ari.ts:58-78,166-176` |
| `settle-approved.ts` leaks the Prisma pool on throw (no `finally`) | `scripts/settle-approved.ts:38,120` |
| No `unhandledRejection`/`uncaughtException` handler; no `app/global-error.tsx` | `instrumentation.ts` |
| pino has **no `redact`** config, unlike Sentry + audit paths | `lib/logger.ts` |
| Superadmin email logged in cleartext, contradicting the hashing policy 100 lines below | `lib/org.ts:120` |
| Public order API writes **no** audit row (dashboard path does) | `app/api/orders/route.ts:91-117` |
| Audit trail floodable: unrated-limit audit writes + `take: 500` cap | `app/actions/org.ts:299`, `admin/activity/page.tsx:13` |
| PII CSV export and Airtable mirror unaudited (client-side export) | `FulfillmentQueueClient.tsx:254` |
| Ari fraud verdicts never reach the audit trail (`return null`) | `app/api/webhooks/ari/route.ts:95-101` |
| Identity link/unlink/authorize endpoints unthrottled | `app/api/{hackatime,lapse}/{authorize,unlink}` |
| OAuth `state` compared with `!==` (only non-constant-time secret compare) | `app/api/{hackatime,lapse}/callback/route.ts:31,34` |
| `state` cookie not bound to user id, not cleared on logout | `authorize/route.ts:17`, `api/logout/route.ts:12` |
| Upload prefix client-supplied, not role-scoped (`shop` writable by PARTICIPANT) | `lib/image-upload-handler.ts:36` |
| `User.email` unique is case-sensitive → duplicate accounts invisible to role tooling | `schema.prisma:80` |
| Lapse `playbackUrl` → `<a href>` with no scheme allowlist (CSP mitigates) | `app/(site)/me/JournalEntryRow.tsx:156` |
| `popup-close` `next` param: `/\evil.com` passes the prefix check | `app/auth/popup-close/page.tsx:10` |
| Unescaped `${recipientName}` in dead email template (0 call sites) | `lib/email/templates.ts:9` |
| `seed.ts` installs an active YSWS with a repo-known API-key hash | `prisma/seed.ts:39` |
| No TLS on Postgres (`sslmode`) or Redis (`rediss://`) | `lib/prisma.ts:17`, `lib/redis.ts:11` |
| App + migrations share the Postgres superuser role | `docker-compose.yml:6,78` |
| `generated/` is committed (25 files) *and* gitignored | `.gitignore:38` |
| Phantom deps: `playwright-core`, `@auth/core`; `npx tsx` unpinned in `flake.nix:70` | `scripts/check-*.mjs`, `auth.ts:3` |
| No CODEOWNERS over `bun.lock`/workflows/`flake.nix` | `.github/` |
| Leftover committed backup source | `app/(site)/page.tsx.bak` |

---

## Verified secure — do not regress

These were checked and cleared by multiple independent auditors. Preserve them.

- **ARI webhook HMAC** — raw body read *before* parsing, `crypto.subtle.verify` (constant-time), ±300s window, delivery-ID receipt via `createMany({skipDuplicates})` **inside the credit-award transaction**, identity bound via `ariSubmissionId`. Fails closed with 503 if the secret is unset.
- **Money/credit core** — `pg_advisory_xact_lock` per user, conditional `updateMany` for stock and balance (cannot go negative), compare-and-set refunds, `assertSubmissionCanBeAwarded`, `reverseSubmissionCredits`, atomic `increment`/`decrement` with a `gte` predicate.
- **Cron never awards credits** — `scripts/sync-ari.ts:152` and `settle-approved.ts:28-36` re-verify Ari phase/decision before touching the ledger.
- **No password auth exists** — HCA OIDC only; no `Credentials` provider, no password column. No plaintext/MD5/SHA1 path.
- **XSS** — zero `dangerouslySetInnerHTML`/`innerHTML` repo-wide; `react-markdown@10.1.0` with `remarkGfm` only, **no `rehype-raw`**, protocol allowlist enforced.
- **SQL** — all 17 raw call sites use tagged templates (`${}` → bound params); all `$*Unsafe` sites use `$1..$n`; no `Prisma.sql`/`raw`/`join` anywhere.
- **SSRF** — every server-side fetch targets a hardcoded host or a validated component; no `fetch(userUrl)`.
- **Command injection** — no `exec`/`spawn`/`eval` in app code; `Bun.spawn` only in tests with `process.execPath`.
- **CSP** — enforced per-request with a nonce + `strict-dynamic`, no production `unsafe-inline`; CI test asserts a client-supplied `x-nonce` is replaced.
- **Sentry redaction** — `sendDefaultPii: false`, scrubber wired into all four `beforeSend*` hooks, drops all headers, decodes percent-encoding to block evasion.
- **Image path segments** — strictly whitelisted (`prefix` allowlist, `userId` regex, 32-hex+`.webp`), no traversal possible.
- **Upload path** — `content-length` check, streaming byte ceiling, 15s read timeout, `reader.cancel()` + `releaseLock()` in `finally`, sharp pixel limit + format allowlist + timeout, per-IP **and** per-user fail-closed quotas.
- **CSRF** — `isSameOrigin` on cookie-authenticated routes + Next 16 default server-action origin check; `Origin`/`sec-fetch-site` on both unlink routes.
- **No CORS headers emitted anywhere** — browser same-origin default applies.
- **No `pull_request_target`**, no `${{ github.event.* }}` shell injection, no secrets to fork PRs, no self-hosted runners.
- **`flake.lock`** — all three inputs pinned with both `rev` and `narHash`.
- **`bun.lock`** — 1162/1162 integrity hashes; `--frozen-lockfile` in all four workflows; `--ignore-scripts` in Docker.
- **`prisma/seed.ts` is unreachable in production** and the seeded API key can't authenticate (`apiKeyPrefix` is null, and `resolveAPIKeyContext` looks up by prefix).

---

## Suggested remediation order

1. **`AUTH_SECRET` placeholder guard** — one function, eliminates the session-forgery class.
2. **Bump `next` to 16.3.6** — one line.
3. **Rate limiter fail-closed by default + Redis timeouts** — removes an entire abuse class and two DoS amplifiers.
4. **Add the CI SCA gate and `permissions: {contents: read}`** — stops the bleeding on supply chain.
5. **Add role checks to `/admin` and `/admin/raffle` + org-scope the order reads** — closes the only confirmed unauthorized-data findings.
6. **`auditLog(params, tx?)`** — restores audit integrity and fixes the double-credit-adjustment bug.
7. **Advisory lock on the project path + raffle eligibility predicate** — fixes the odds-manipulation chain.
8. **Email queue claim step + webhook body cap** — two small, high-value changes.
9. **Token expiry** for recipient links.
10. **Recipient magic-link + PII-encryption fixes** (expiry, key required, no plaintext fallback).

Items 1–3 are small, low-risk, and close the highest-severity findings. Items 7 and 10 need design decisions before code.

---

## Notes on this audit

- **Read-only.** No files were modified during the audit. This report is the only artifact created.
- **Working tree was dirty** during the audit (many modified files under `app/(admin)/admin/**`, plus **untracked** `app/actions/batches.ts`). Findings reflect the working tree, not a commit. `app/actions/batches.ts` is untracked, so several of its findings would vanish if that file is removed.
- **Verification.** 15 load-bearing claims were independently re-checked by the orchestrator against source, including the CVE advisory via the GitHub Advisory API and OSV (§0.2), the framework's own documentation on layout-based auth (§3.1), the fail-open code path (§1.1), the advisory-lock asymmetry (§2.1), and the `AUTH_SECRET` length arithmetic (§0.1).
- **Not covered:** no DAST, no fuzzing, no test execution, no dependency install. Production infrastructure (Caddy config, orchestrator, log collection, Sentry alert rules, actual env values) is outside the repo. Whether Hackatime/Lapse permit multiple accounts per email affects the severity of §2.3. Whether an untrusted producer reaches §2.2 depends on whether organizers are treated as trusted first parties.
- **`security.md` does not exist** but is referenced by `scripts/run-retention.ts:2` and `instrumentation-client.ts:7`. Every control in this repo currently lives as an inline code comment; there is no artifact recording the threat model, the per-flow invariants, or accepted risks. Writing one is the highest-leverage non-code action available.