# Embassy — Full Security Audit

**Date:** 2026-09-16 (overnight autonomous audit)
**Scope:** entire working tree at commit `6d15dca` + uncommitted refactor in progress (103 files changed), live dev instance on `:3000`, Postgres on `:5566`, Redis on `:6379`, git full history, CI, Docker, Nix, `.env` handling.
**Method:** manual review of every API route, every server action, every privileged page, the auth stack, the data layer (schema + live DB contents), logging/telemetry, third-party egress (Airtable/Loops/Mailpit/GitHub/Hackatime), plus live probing (curl, direct DB/Redis inspection, spoofing attempts). **No code was modified.**

---

## TL;DR

The codebase is well-built defensively: API keys are argon2-hashed, recipient PII is AES-GCM-encrypted at rest, server actions are consistently role/ownership-checked, SQL is fully parameterized, and secret scanning runs triple-layered in CI. No SQLi, no XSS sinks, no SSRF, no IDOR, no open redirects, no secrets in git history.

**The two real problems are outside the code:**

1. **RIGHT NOW:** `ADMIN_BYPASS="true"` in `.env` + `next dev` bound to **all interfaces** (`0.0.0.0:3000`). I walked up from a LAN IP with no cookie and got HTTP 200 on `/admin/users` with user emails rendered, 200 on the admin-only `GET /api/feedback`, and full access to every admin server action (role changes, credit grants, passport issuance, API-key regeneration). Anyone on your network currently owns this app as SUPERADMIN.
2. **Hack Club OAuth tokens are stored in plaintext** in `Account.access_token` / `refresh_token` / `id_token` (verified in the live DB — 49-char JWT, plaintext). A DB leak = persistent account-access exposure for every user. The Hackatime token in the same database *is* encrypted — the HCA path was simply missed.

Everything else is medium/low; details, evidence, and per-field "plaintext vs hashed vs encrypted" verdicts below.

---

## Severity summary

| # | Finding | Severity | Status/Verification |
|---|---|---|---|
| 1 | `ADMIN_BYPASS=true` + dev server listening on `*:3000` → anonymous SUPERADMIN over LAN | **Critical (env)** | Exploited live |
| 2 | HCA OAuth access/refresh/id tokens stored plaintext in `Account` | **High** | Confirmed in live DB |
| 3 | Rate-limit & feedback-dedup identity spoofable via `X-Forwarded-For` when not behind trusted proxy | **High (deploy-dependent)** | Exploited live (8/8 spoofed posts accepted) |
| 4 | `recipientToken` (256-bit magic-link bearer token) stored plaintext in DB; hash-at-rest is feasible and not done | **Medium** | Schema + code review |
| 5 | `GET/POST /api/orders` responses include `recipientToken` → an `orders:read` API key leaks impersonation-capable magic links | **Medium** | Code review |
| 6 | Airtable mirror ships user + recipient emails/names to third party despite comments claiming "PII never mirrored" | **Medium** | Code review |
| 7 | PII proliferation: plaintext emails/names in `AuditLog` (before/after/description) + IP+UA on 100% of rows; no retention/purge for PII at all | **Medium** | Code + live DB (2046 audit rows, all with IP) |
| 8 | Sentry server-side scrubbing is heuristic; cookie/authorization headers rely on a length>50 accident; exception messages/breadcrumbs not scrubbed | **Medium** | Code review |
| 9 | Zero security headers at app level (CSP/HSTS/XFO delegated entirely to Caddy; `X-Powered-By` exposed) | **Medium** | Verified live (response headers) |
| 10 | Empty `apiKeyScopes` array = key gets *all* scopes (fail-open); schema default `["orders:write"]` vs code default `["orders:read","orders:write"]` drift | **Low** | Code review |
| 11 | Two conflicting `RATE_LIMITS` definitions (`lib/constants.ts` vs `lib/rate-limit.ts`) | **Low** | Code review |
| 12 | Legacy null-prefix API keys → per-request argon2 verify against every legacy row (unauthenticated CPU-DoS if any legacy row exists; currently zero rows) | **Low** | Live DB (`YSWS` table empty) |
| 13 | `allowDangerousEmailAccountLinking: true` — safe only while hackclub is the sole provider (tripwire) | **Low** | Code review |
| 14 | `trustHost: true` + proxy signin-redirect built from request `Host` — fine behind Caddy, exploitable if app ever exposed directly | **Low** | Code review |
| 15 | Recipient photo upload trusts client-declared MIME (no magic-byte check); encrypted 5MB blobs accumulate in Postgres, no lifecycle | **Low** | Code review |
| 16 | Cookie banner accept/reject are decorative — Sentry browser tracing runs regardless | **Low (compliance)** | Code review |
| 17 | Bypass user row `dev-admin-bypass` is upserted with role SUPERADMIN and persists in DB even after bypass is turned off | **Low** | Code review |
| 18 | Leaderboard exposes name + slackId of all accepted participants to any signed-in user | **Info** | Code review |
| 19 | Audit IP taken from **leftmost** XFF hop (client-controlled) → audit IP is spoofable; inconsistent with rate limiter which uses rightmost | **Info** | Code review |
| 20 | In-flight refactor currently breaks the whole app (`RoleEditorForm.tsx` client component imports `lib/org.ts` → `next/headers`): all routes incl. `/api/auth/*` 500. CI typecheck catches it; don't merge broken, and note dev 500 pages dump source + paths to any requester (LAN, see #1) | **Info/Availability** | Observed live |

---

## 1. Critical — admin bypass is ON and network-reachable (verified)

**Evidence (all executed against your machine tonight):**

- `.env` contains `ADMIN_BYPASS="true"` (and `ADMIN_BYPASS_HOURS="20"`, which fakes 20 tracked hours for the bypass user).
- `next dev` listens on **`*:3000`** (`ss -tlnp`), and `http://192.168.29.43:3000/api/health` → `200 {"status":"healthy"}` from the LAN interface. No firewall in front.
- `curl http://192.168.29.43:3000/admin/users` (no cookie) → **200 with rendered user emails** (`cloudglides@proton.me` present in the HTML).
- `curl http://127.0.0.1:3000/api/feedback` (no cookie) → **200 with the feedback dataset** — this route is documented "ADMIN-only" and passes because the synthetic bypass user is a SUPERADMIN.
- Every server action in `app/actions/*` runs through `getCurrentUser()` (`lib/org.ts:44`), which returns the bypass user with `role: bypassRole()` (default `SUPERADMIN`) whenever the env flag is on. So *from the network*: `setRoleAction` (change anyone's role — including granting a real attacker-controlled HCA account SUPERADMIN by email), `addOrganizerAction`, `adjustCreditsAction`, `regenerateApiKeyAction` (harvest fresh YSWS API keys), `issuePassportAdminAction`, `syncAirtableAction`, `processEmailQueueAction`, order edits/state/cancel, and credit-gated purchases as "Dev Admin".

**Why the guardrails didn't save you (they're good, but scoped wrong):**
- `validateEnv()` rejects `ADMIN_BYPASS` only when `NODE_ENV=production`, and `docker-compose.yml` never passes the variable into the container — so *production deploys* are protected. This is a **dev-workstation and preview-environment** risk: anyone who can reach port 3000 owns the app, and the machine's firewall currently doesn't cover it.

**Fix (pick at least one):**
- Turn `ADMIN_BYPASS` off in `.env` when not actively testing (it silently turns a dev box into an open admin panel).
- Bind dev to loopback: `next dev -H 127.0.0.1` in `package.json` scripts.
- Add a host/IP guard inside `isAuthBypassEnabled()` (e.g. refuse if the request host isn't loopback), not just a `NODE_ENV` check — `ADMIN_BYPASS_ROLE` inherits the same flag, so one choke point is enough.
- Delete the `dev-admin-bypass` SUPERADMIN row (and set its role to `PARTICIPANT` on upsert) once testing ends — it survives after you disable the flag (`lib/org.ts:50-63`).

## 2. High — Hack Club OAuth tokens stored in plaintext (verified in live DB)

`@auth/prisma-adapter` writes the provider's raw tokens into `Account`:

- Live check: the `hackclub` account row has `access_token` (49 chars, JWT-looking, **no encryption envelope**), plus non-null `refresh_token` and `id_token`. The `hackatime` row in the *same table* **is** encrypted (`iv:ciphertext` base64 envelope from `encryptPII`).
- Impact: anyone with DB read (SQLi we didn't find, backup, exfil) gets long-lived HCA tokens → account-level access to whatever the `openid profile email name slack_id` scope grants upstream, not just this app. Also: session strategy is **JWT**, so these columns are never actually used by the app — you store risk with zero benefit.

**Fix (one line class of change):** extend the custom adapter you already have in `auth.ts` with `createAccount`/`updateAccount` that either (a) don't persist `access_token`/`refresh_token`/`id_token` (simplest, app doesn't read them), or (b) run them through `encryptPII()` like `lib/hackatime.ts:linkUser` does. Add a migration to null out existing rows.

## 3. High — rate limiter / feedback dedup identity is spoofable without a trusted proxy (verified live)

- `getClientIdentifier()` (`lib/redis.ts`) uses the **rightmost** `X-Forwarded-For` hop — correct *only* when Caddy is appending. On the direct-bound dev server the header is fully attacker-controlled: I posted feedback 8× with `X-Forwarded-For: 8.8.8.<n>` and got 8× 200 against a 5/hour cap, and repeated 409 only for the *same* spoofed identity. The recipient-form token-guessing limiter and the `/api/auth/signin` limiter use the same identifier.
- `rateLimit()` **fails open** on Redis outage (documented, deliberate — fine).
- If the app is ever reachable without Caddy (dev exposure per #1, a port-forward, a healthcheck bypass, direct container port mistake), every public abuse control is off.

**Fix:** behind Caddy this is OK, but make it tamper-proof: configure the limiter to trust `XFF` only when `HOST_HEADER`/peer is a known proxy (or in prod, read the peer address that Node sees), and/or bind `next start`/dev to loopback (compose already maps `127.0.0.1:3000:3000` — keep that habit everywhere). Also strip client `XFF` at Caddy (`header_up`) so exactly one trusted hop exists.

## 4. Medium — recipient magic-link token: plaintext at rest; hashing is feasible

`PassportOrder.recipientToken` (32 random bytes hex from `crypto.getRandomValues` — good generator) is stored **plaintext with a unique index**, and pages do `findUnique({ where: { recipientToken } })`. This is the *only* credential granting the recipient flow, which is powerful:
- `/recipient/<token>` (while `AWAITING_RECIPIENT_DETAILS`) lets the holder submit/overwrite name, **email** (re-pointing the shipment's contact), encrypted address, photo, emergency contact; `/track/<token>` reveals name+email+shipment state.

For values the app only needs to *compare* (unlike the address PII, which genuinely needs decrypt), you can store `SHA-256(token)` and look up by hash — DB leak then no longer yields working magic links. API keys in this repo already demonstrate the better pattern (argon2 + prefix index), so this is an inconsistency, not an unknown. Also note the token travels in email (URL scanners at the receiving org may fetch it — inherent to magic links; keep it out of `Referer` by not linking externally from `/track`/`/recipient` pages — today it's only `mailto:`, fine) and **Caddy access logs will record every token in the URL path** (log retention = PII retention).

**Fix:** store `recipientTokenHash` (sha256 hex), look up by hash; return the raw token only to the organizer/admin UI that generates it. Backfill migration is straightforward.

## 5. Medium — `recipientToken` exposed to anyone holding an `orders:read` API key

`app/api/orders/route.ts` `ORDER_FIELDS` includes `recipientToken` in **both** `GET /api/orders` and the `POST` response, and is also returned to session callers. An API key is org-level, often embedded in shop integrations; `orders:read` then silently grants *recipient impersonation* (submit details / redirect the order email) for every order of that YSWS, beyond its nominal scope.

**Fix:** drop `recipientToken` from the `orders:read` projection (organizers who need it already get it in the dashboard, and `regenerateTrackingTokenAction` exists); or make the magic link derivable server-side only. If you keep it, document loudly that an API key ⇒ full order takeover, and consider per-scope keys ("links").

## 6. Medium — Airtable mirror contradicts its own privacy claim

`lib/airtable-sync.ts` header comment: "Secrets and PII … are never mirrored". Reality: the `Users` table mirrors every user's **name + email + role + credit balance**, `Orders` mirrors **recipient name + email**, `Shop Orders`/`Submissions`/`Credit Transactions` mirror user emails (and credit-note free text). That's a one-way export of your user base's PII to a third-party SaaS with a broad API key stored in env. It may well be an intentional ops tradeoff — but it should be *decided and documented*, not slipped past a comment that promises the opposite. If accepted: use an Airtable key scoped to this base only, restrict base sharing, and fix the comment; if not: drop the email columns (internal ids are enough for a dashboard mirror).

## 7. Medium — PII proliferation & retention (audit log + everywhere email is copied)

- `AuditLog` rows contain plaintext emails/names inside `beforeValue`/`afterValue`/`description` in several actions (`setRoleAction`, `addOrganizerAction`, `issuePassportAdminAction` afterValue `{recipientName, recipientEmail}`, `createOrderAction`, `updateOrderDetailsAction` full email/name diff) — i.e. you carefully encrypt addresses, then copy emails into an unencrypted JSON audit trail. The audit *trail* itself (IP + UA on all 2046 live rows, request ids, actor ids) has **no retention job**; `EmailDelivery` (every recipient email ever emailed) has none; delivered passports' encrypted addresses/photos/PII have no purge policy (`archivedAt` exists but nothing deletes it).
- `getClientInfo()` (`lib/request-id.ts`) takes the **leftmost** XFF hop — trivially spoofed audit IPs (the rate limiter uses the rightmost; pick one convention, rightmost-behind-proxy, in both).
- Redis: `feedback:<ip+UA>` keys hold IP+UA for 30 days (ttl'd, fine), but `getClientIdentifier` base64s a UA slice — minor, note only.

**Fix:** hash (or omit) email values inside audit payloads (`sha256(email)` still lets you correlate), add a scheduled delete: audit rows older than N months, purged recipient PII (address/emergency/photo) X months after `DELIVERED`/`archivedAt`, cap `EmailDelivery`.

## 8. Medium — Sentry scrubbing is heuristic with gaps

`lib/sentry.ts` scrubs event `request`/`extra` and redacts emails/tokens/keys by pattern and key-name. Good intent, real gaps:
- `beforeSend` does **not** touch `event.message`, `exception.values[].mechanism/handled` context, or **server-side breadcrumbs** (Sentry's `Console`/`Http`/`Prisma` breadcrumbs can capture arguments/URLs, including a `/track/<token>` or an email in a log line — the auto-generated ones bypass your `addSentryBreadcrumb` scrubber).
- `cookie`/`authorization` header values only survive because a JWT is `length>50` and hits the address-like rule — an accident, not a policy. Set `beforeSend` to explicitly delete `event.request.headers.cookie`/`authorization` (the client-side file already does exactly this — mirror it server-side), plus `maxBreadcrumbs: 0` for console/http or an allowlist.
- `scrubPII`'s >50-char+digits rule will also nuke legitimate strings (tracking numbers with letters are fine, long free-text notes become `[PII_REDACTED]`) — acceptable; flag so nobody "optimizes" it away.
- `captureOrderError`/`captureAPIError` scopes are clean (ids + prefixes only) — good.

## 9. Medium — no security headers at the app; all-or-nothing dependency on Caddy

`next.config.ts` deliberately defers CSP/HSTS/XFO to Caddy. Live responses carry only `x-request-id` + `X-Powered-By`. If Caddy's site block ever regresses (or the container is reached directly, see #1/#3), you have zero defense-in-depth: frameable pages, no HSTS, inline-script everything.

**Fix:** set baseline headers in `next.config.ts` `headers()` (`X-Frame-Options: DENY`, `Content-Security-Policy` (at minimum `frame-ancestors 'none'`), `Referrer-Policy: same-origin`, `Strict-Transport-Security` on https, `poweredByHeader: false`) and let Caddy *add*, not *be*. `scripts/smoke-test.sh` already checks XFO — make it also check CSP/HSTS, and check `/admin/*` redirects un-authenticated clients in the staging run.

## 10. Data inventory — what exists, in what form, visible to whom (the "hash or encrypt?" pass)

| Data | Current form | Readers | Verdict |
|---|---|---|---|
| User password | none (OIDC only) | — | ✅ nothing to store |
| Session | encrypted JWT cookie (`AUTH_SECRET`), httpOnly/Lax, 30d | browser, server | ✅ good; no server-side revocation (role changes *are* immediate via DB fetch — the right call) |
| HCA OAuth tokens | **plaintext** in `Account` | DB, anyone with DB read | ❌ finding #2 (drop or encrypt; not read by app) |
| Hackatime OAuth token | AES-256-GCM `iv:ct` (`User.hackatimeTokenEncrypted` + Account row) | app only | ✅ correct choice (needs plaintext for API calls); consider key-id/version prefix for rotation |
| Recipient address, city, state, postal, emergency contact, DOB field, photo | AES-256-GCM per value, random 12-byte IV; only decrypted on `/recipient/<token>` | recipient (token holder); **no admin UI can even read them** (by design today) | ✅ encrypt (can't hash — plaintext needed for fulfillment); ⚠️ verify the fulfillment story: HQ *must* be able to print labels from this data at some point — when you build that path, gate it (superadmin? per-org?), audit decrypt events, and don't cache plaintext |
| Recipient/creator emails, names (User, PassportOrder, PassportRecipient, Shipment, EmailDelivery) | plaintext | app, organizers via dashboard/API, admins, now also **Airtable/Loops** | ⚠️ needed plaintext (email is a lookup + delivery key); hash would break it — control *spread* instead (findings #5–#7) |
| `recipientToken` | plaintext | holder of token; **API-key readers + logs** | ❌→ ✅ SHA-256-at-rest feasible (finding #4) |
| YSWS API key | argon2id hash + 8-char prefix + last-4 display | hash compare server-side; never recoverable | ✅ best-practice already (this is the model #4 should copy minus argon2's cost, since you need exact-hash lookup) |
| User IP + UA | plaintext in `AuditLog`, Redis rate-limit keys, Caddy logs | admins (activity page) | ⚠️ fine; add retention (#7), fix leftmost-XFF (#7) |
| Slack id / HCA id | plaintext, unique | admins, leaderboard (#18) | ✅ operational ids, low risk |
| Credit balances | plaintext integer; ledger `CreditTransaction` | owners, admins | ✅ must be queryable; race-safe (`updateMany gte`, advisory locks) |
| Journal entries, project descriptions, AI declarations | plaintext (max-lengthed, no HTML rendering) | owner + admins/organizers via gallery later | ✅ acceptable; react-markdown without `rehype-raw` = no stored XSS |
| Env secrets (`AUTH_SECRET`, `PII_ENCRYPTION_KEY`, client secrets, Airtable/Loops keys) | `.env` on disk (0644, user-owned), sops-encrypted in prod per old BOOTSTRAP doc; excluded from images via `.dockerignore` | process only | ✅; rotate `AUTH_HCA_CLIENT_*` if this box is a personal dev host sharing those with anything else; `PII_ENCRYPTION_KEY` has **no versioning** — rotation requires decrypt/re-encrypt pass (worth scripting *before* keys ever turn over) |

## 11. Verified clean (what I attacked/checked and found solid)

- **API routes:** `/api/health` (no data leak), `/api/feedback` (413 over-size guard verified live; JSON parsed safely; 409 double-submit NX race closed; GET admin-gated), `/api/orders` (401 without key/session verified live; prefix→argon2 verify; expiry enforced; scope checked; 401 does not distinguish bad key vs missing org — good), `/api/hackatime/*` (state cookie `__Host-` when https, 10-min TTL; email-match required before linking → no cross-user data push; unlink is same-site POST + Lax cookies → CSRF-resistant; projects route validates cached payload shape), `/api/auth/*` (`handlers` untouched but signin/callback rate-limited; Auth.js v5 signed CSRF cookie confirmed live; default `callbackUrl` guard is same-origin — verified in `@auth/core` source).
- **Server actions:** every one re-checks auth server-side; no IDOR — projects/journal owned by `userId`, orders gated by `verifyYSWSAccess`/`isOrgMember` (including the clever cross-org mix-up guard in `createOrderAction`), recipient gated by token+regex+rate-limit, shop destructive ops superadmin-only, role changes superadmin-only with self-lockout protection, `hasRole(user.id!==...)` check in `verifyYSWSAccess` prevents probing others' access.
- **Money/credits logic:** double-accept guarded (`updateMany` where `creditsAwarded: null`), double-refund guarded, spend-with-`gte` guard, pg advisory locks per user, stock conditional decrement — all correct under concurrency, with passing unit tests in `lib/services/*.test.ts` (CI runs `bun test`).
- **State machine:** transitions strictly linear + terminal-only-to-intake; cancel superadmin-only.
- **Inputs:** zod everywhere; url fields http(s)-only-refined (blocks `javascript:`); lengths bounded; no `dangerouslySetInnerHTML`/`eval`/`new Function` anywhere in app code; `react-markdown` without raw-HTML plugin; Prisma everywhere (only two `$queryRaw`/`$executeRaw`, both static).
- **SSRF:** only fixed hosts (`github.com`→`api.github.com` with strict repo-URL parse, hackatime, airtable, loops, mailpit from env); `next/image` restricted to 4 allowlisted https hostnames.
- **Auth design:** JWT strategy + fresh DB role per request = instant privilege revocation; email treated as verified only when the IdP says `email_verified`; `sub` claim required; no email is trusted unless verified (profile() nulls it otherwise) — this is what makes `allowDangerousEmailAccountLinking` tolerable today (#13).
- **Secrets:** full `git log -S` scan for all six live secret values and `.env` path-history → **never committed** (only placeholders in removed infra docs); CI runs TruffleHog + Gitleaks (custom rules, tight allowlist) + detect-secrets weekly and on PR.
- **Local services:** Redis (`requirepass=""`) and Postgres (`whoami/whoami`, no TLS) are loopback-bound — probed `192.168.29.43:6379/5566` → connection refused. OK for this box; if you ever host Redis elsewhere, add `requirepass`/ACLs (unauthenticated Redis = rate-limit reset, cache poisoning of `/api/hackatime/projects` (validated string-array, so limited), feedback-board graffiti, and leaderboard number injection).
- **Compose/Dockerfile:** app binds `127.0.0.1:3000:3000`, non-root `nextjs` user, standalone minimal runner, compose omits `ADMIN_BYPASS`/bypass-hours entirely, `assertEnv` hard-fails production with bypass set. Keep it that way.

## 12. Live-probe log (what was actually run)

| Probe | Result |
|---|---|
| `GET /admin/users` no-cookie via LAN IP | **200**, emails rendered → #1 |
| `GET /api/feedback` no-cookie | **200**, dataset returned → #1 |
| `POST /api/feedback` same identity ×2 | 200 then 409 (dedup works) |
| `POST /api/feedback` 8× spoofed XFF | 8× 200 → #3 |
| `POST /api/feedback` >2KB body | 413 (guard works) |
| `GET/POST /api/orders` no/invalid key | 401 (correct) |
| `GET /track,/recipient/<zeroed-token>` | 404 (no enumeration oracle) |
| `GET /api/auth/csrf` | HttpOnly, SameSite=Lax, signed token |
| `GET /api/auth/providers` | 500 only due to #20 compile break |
| LAN reachability of 6379/5566 | refused (loopback-bound) |
| DB inspection | hackclub tokens plaintext, hackatime encrypted, 0 YSWS/orders/recipients, 2046 audit rows w/ IPs |
| git history `-S` for each live secret + `.env` adds | clean |
| header inspection | no CSP/HSTS/XFO; `X-Powered-By: Next.js` → #9 |

## 13. Recommended action order (when you wake up)

1. `ADMIN_BYPASS` → `"false"` in `.env` (or `-H 127.0.0.1` dev binding), delete/downgrade the `dev-admin-bypass` DB row. *(5 min, removes the critical)*
2. Adapter change to stop persisting (or encrypt) HCA `Account.*_token` + SQL null-out migration. *(finding #2)*
3. Hash `recipientToken` at rest; strip it from `orders:read` responses. *(#4/#5)*
4. Decide the Airtable/Loops email-PII question and reconcile the comments; hash emails in audit payloads; add PII retention jobs. *(#6/#7)*
5. Baseline security headers in `next.config.ts` + extend smoke-test assertions. *(#9)*
6. Small hygiene: single `RATE_LIMITS` source of truth (#11), fail-closed empty-scopes + align defaults (#10), explicit cookie/header deletion in server Sentry `beforeSend` (#8), clean up the legacy null-prefix-key fallback once no rows need it (#12), fix the in-flight `RoleEditorForm`→`lib/org` client-import (use a plain-constants module) so CI and login go green (#20).

*Report generated from code at working-tree state (uncommitted `feat/leaderboard` refactor included). Where a finding quoted a file, line numbers refer to that state. No source files were modified by this audit; the only writes were the test feedback rows pushed into local Redis and this `security.md`.*
