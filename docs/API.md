# API

Every route under `app/api/`. What each one does, who may call it, and what
stands between it and the data.

Source is `app/api/**/route.ts`. Where behaviour is decided somewhere else (a
helper in `lib/`, a proxy rule), that file is named.

## Routes

| Method | Path | Does | Mutates |
| --- | --- | --- | --- |
| GET, POST | `/api/auth/[...nextauth]` | Auth.js handlers: sign in, callback, session, confirm pages | Yes, session |
| GET | `/api/avatar/[userId]/[rev]` | Serves a maker's Slack or GitHub avatar, cached in Redis for 7 days | No (cache write only) |
| POST | `/api/feedback` | Records one `useful` boolean and a page path | Yes, Redis list |
| GET | `/api/feedback` | Returns the 100 most recent feedback entries | No |
| GET | `/api/hackatime/authorize` | Starts Hackatime OAuth, mints state and cookie | Yes, cookie |
| GET | `/api/hackatime/callback` | Redeems OAuth code, links Hackatime to the maker | Yes, account link |
| GET | `/api/hackatime/projects` | Lists the maker's Hackatime projects, cached 60s | No (cache write only) |
| POST | `/api/hackatime/unlink` | Severs the Hackatime link | Yes, account link |
| GET | `/api/health` | Runs `SELECT 1` against the database | No |
| GET | `/api/images/[prefix]/[userId]/[file]` | Streams one uploaded image out of R2 | No |
| GET | `/api/lapse/authorize` | Starts Lapse OAuth with PKCE | Yes, cookies |
| GET | `/api/lapse/callback` | Redeems OAuth code, links Lapse to the maker | Yes, account link |
| GET | `/api/lapse/timelapses` | Pages through the maker's Lapse timelapses | No |
| POST | `/api/lapse/unlink` | Severs the Lapse link | Yes, account link |
| GET | `/api/logout` | Redirects to the Auth.js confirm page | No |
| POST | `/api/logout` | Signs the caller out and clears OAuth cookies | Yes, session |
| GET | `/api/orders` | Lists passport orders for a YSWS | No |
| POST | `/api/orders` | Creates a passport order and emails the recipient | Yes, order plus email |
| POST | `/api/uploads` | Stores one image in R2, returns its public URL | Yes, storage |
| POST | `/api/uploads/mint` | Returns 410. Presigned minting is retired | No |
| POST | `/api/webhooks/ari` | Settles Ari review decisions | Yes, status and credits |

`/api/uploads/mint` is dead on purpose. `/api/uploads` still exists and takes
the body directly.

## Authentication

### Session only

`getCurrentUser()` or `getCurrentUserWithRole()`, no role check. Every one of
these redirects to sign in or returns 401.

- `/api/hackatime/*` (all four)
- `/api/lapse/*` (all four)
- `/api/logout` POST
- `/api/uploads`
- `/api/lapse/timelapses`

### Role required

`/api/feedback` GET needs `hasRole(user.role, "ADMIN")`. ADMIN or above. The
rate limit runs first, then the role check, matching every other route here, so
an unauthenticated caller gets a 429 rather than a 403 and no session is
resolved until the caller is known to be inside quota.

### Org member plus scope

`/api/orders` is the only route in `app/api/` that takes an API key. Both
methods call `resolveAPIKeyContext` (`lib/ysws-context.ts`), which accepts
either a bearer key or a session and returns a `orgId` and a `yswsId`.

API key path. The key must start with `wom_`, be at least the prefix length
plus 8, match an active YSWS by hashed comparison, not be expired, and carry
the scope the method needs (`orders:read` on GET, `orders:write` on POST).

Session path. `hasRole(user.role, "ORGANIZER")` is enforced even though the
caller still holds their `OrgMember` row. A demoted organizer keeps that row,
so membership alone would not be revocation. POST then calls
`verifyYSWSAccess` on the resolved YSWS.

GET splits further. An ADMIN sees every order in the org. An ORGANIZER sees
only orders for YSWS ids they hold a membership on.

### Webhook HMAC

`/api/webhooks/ari` has no session. It is authenticated by the Ari SDK's
signature check. Covered on its own below.

## Unauthenticated routes

`proxy.ts` keeps these paths out of the session gate: `/api/auth`, `/api/logout`,
`/api/health`, `/api/feedback`, `/api/orders`, `/api/webhooks/ari`,
`/api/images`. `/api/avatar` and `/api/uploads` are not on that list, so the
proxy redirects an anonymous caller before the route runs.

The ones that reach a handler with no credentials at all:

**`/api/auth/[...nextauth]`** is owned by Auth.js, which does its own CSRF check
and only ever sets the caller's own session.

**`/api/logout`** POST reads nothing and ends the caller's own session. It is
same-origin checked. GET clears nothing, it forwards to Auth.js' confirm page.

**`/api/health`** runs `SELECT 1` and returns a status word. Nothing about the
result beyond healthy or not.

**`/api/feedback` POST** is anonymous by design. Three things bound it: a rate
limit of 5 per hour per client, a Redis `SET NX` on `feedback:<identifier>` so
one client can only ever submit once per retention window, and a 2 KiB body cap.
The dedup key means the endpoint cannot be used as a write amplifier even by a
distributed caller with a rotating address. The GET is ADMIN gated.

**`/api/orders`** is reachable without a session at the proxy, but the route
itself rejects anything `resolveAPIKeyContext` will not vouch for. The proxy
allowlist here is convenience, not the auth boundary.

**`/api/images/[prefix]/[userId]/[file]`** serves stored uploads to anyone. This
is public image delivery and is meant to be. The filename is a 32 hex character
value generated at upload time and is not guessable, the prefix must be one of
`thumbnails`, `journals`, `shop`, and the user id is `[a-zA-Z0-9_-]+`. Uploads
are images of projects and journal entries, and their URLs are already printed
in places other people can read.

**`/api/webhooks/ari`** is the sixth case and is covered in its own section.

**`/api/uploads/mint`** returns 410 for everyone. It reads no body and touches no
storage.

**`/api/avatar`** is a caching proxy for a maker's Slack or OAuth profile image.
Its source is either `User.image` or a URL built from a fixed public host and an
encoded Slack id, so no PII-bearing image can be pointed at it. Both path
segments are regex-validated, the response is capped at 512 KiB, and the upstream
host is resolved once and pinned: `lib/avatar.ts` refuses the name if any of its
addresses is private, then dials that checked address rather than letting `fetch`
re-resolve it.

## Untrusted input

| Route | Input | Validator |
| --- | --- | --- |
| `POST /api/orders` | JSON body | `createOrderSchema` (zod) |
| `POST /api/feedback` | JSON body | `feedbackSchema` (zod) |
| `GET /api/lapse/timelapses` | `cursor` query param | length under 512 plus `/^[A-Za-z0-9_-]+$/` |
| `GET /api/avatar` | `userId`, `rev` path params | `USER_ID` and `REV` regexes |
| `GET /api/images` | `prefix`, `userId`, `file` path params | `isUploadPrefix` plus two regexes |
| `POST /api/uploads` | `x-upload-prefix` header | `isUploadPrefix`, plus exact content-type match |
| `GET /api/hackatime/callback` | `code`, `state`, `error` query params | state matched against `readBoundState` |
| `GET /api/lapse/callback` | same, plus PKCE verifier | state matched against `readBoundState`, verifier from cookie |
| `POST /api/logout`, both unlink routes | `Origin`, `Sec-Fetch-Site` headers | `isSameOrigin` |
| `POST /api/orders` | `Origin`, `Sec-Fetch-Site` headers | `isSameOrigin` |

`readBodyWithLimit` (`lib/http.ts`) sits in front of every body read in
`app/api/`. Next.js route handlers have no `bodySizeLimit`, so an unauthenticated
`request.json()` is an unbounded allocation. It refuses on a declared
`content-length` over the cap without reading, and counts the stream chunk by
chunk otherwise.

Caps: 8 KiB on orders, 256 KiB on the Ari webhook, 2 KiB on feedback,
5 MiB on uploads.

`isSameOrigin` anchors on `Host`, not `request.url`, because Next.js rebuilds
`request.url` from `AUTH_URL` and behind Caddy the two name different origins.
It reads `X-Forwarded-Host` and `X-Forwarded-Proto` only when `TRUST_PROXY` is
set, since trusting a peer-controlled forwarded header is the same bug as the
one it replaced. An absent `Origin` passes, which is correct for same-origin form
posts and for API clients. Pair it with a non-GET method and the
`Sec-Fetch-Site` check, both of which `isSameOrigin` does.

One route does not use it. `/api/uploads` compares `Origin` against
`new URL(request.url).origin` inline, inside `handleImageUpload`
(`lib/image-upload-handler.ts`). That is the comparison the other four routes
were moved off. The proxy's session gate is what covers it today. Worth
changing if the same helper is ever reused elsewhere.

### OAuth state binding

Both authorize routes put `<userId>.<state>` in the state cookie, not the bare
state. Both callbacks read it back and refuse unless the embedded user id is
whoever is currently signed in. The cookie has its own 10 minute TTL and is not
scoped to the session that minted it, so on a shared browser an abandoned flow
would otherwise resolve against whoever signs in next. Without the binding, the
first maker's Hackatime lands on the second maker's account.

Each callback also verifies identity against the provider before linking:

- Hackatime checks the maker's verified email is in the Hackatime account's
  email list.
- Lapse exposes no verified email, so it checks the Hack Club Slack id instead.
  Both sides come from the same identity system, so an equal, non-empty Slack
  id means the same person. It fails closed when either side is empty.

Every refusal in both callbacks goes through `logLinkRejection`, which writes
the attempt to a durable store. These redirects are otherwise the only trace of a
CSRF'd link attempt.

## Rate limits

All values from `RATE_LIMITS` in `lib/rate-limit.ts`. Keyed by client IP unless
stated.

| Route | Window | Limit | Key |
| --- | --- | --- | --- |
| `/api/auth/[...nextauth]` signin and callback only | 15 min | 20 | IP |
| `/api/hackatime/authorize`, `/callback`, `/unlink` | 15 min | 20 | IP |
| `/api/lapse/authorize`, `/callback`, `/unlink` | 15 min | 20 | IP |
| `/api/orders` GET and POST | 1 min | 30 | IP |
| `/api/feedback` POST | 1 hour | 5 | IP |
| `/api/feedback` GET | 1 min | 30 | IP |
| `/api/avatar` | 1 min | 120 | IP |
| `/api/images` | 1 min | 120 | IP |
| `/api/hackatime/projects` | 1 min | 30 | IP and user id |
| `/api/lapse/timelapses` | 1 min | 30 | IP and user id |
| `/api/uploads` | 1 hour | 30 | IP |
| `/api/uploads` | 24 hours | 20 | user id |
| `/api/webhooks/ari` | 1 min | 120 | IP |
| `/api/health`, `/api/logout`, `/api/uploads/mint` | none | | |

When Redis is unreachable the limiter keeps enforcing from an in-process
counter rather than dropping the limit, so across N replicas the ceiling during
an outage is `maxRequests * N` rather than unbounded. Two callers differ from
the rest: `/api/uploads` turns a degraded quota into a 503 rather than letting
the upload through, and `/api/uploads` is the only route that checks the quota
after auth.

## The Ari webhook

`POST /api/webhooks/ari`, in `app/api/webhooks/ari/route.ts`.

### Establishing authenticity

Order of operations in the handler:

1. `isAriEnabled()` gates on `FEATURE_ARI`, `ARI_PROGRAM_ID`,
   `ARI_SIGNING_SECRET` and `ARI_WEBHOOK_SECRET`. Any missing gives 503.
2. Rate limit, 120 per minute.
3. `readBodyWithLimit` at 256 KiB, giving 413 past that.
4. The bytes are wrapped in a fresh `Request` and handed to
   `Ari.webhooks.createHandler`, which is the only thing that authenticates
   anything.

The SDK requires three headers and verifies all of them: `X-Ari-Signature`,
`X-Ari-Timestamp` and `X-Ari-Delivery-Id`. The timestamp must be within 300
seconds of now. The signature is an HMAC over
`"${timestamp}.${deliveryId}.${rawBody}"`, compared in constant time. A missing
or bad one is a 400 and `on_event` never runs.

Step 3 exists because the SDK buffers the whole request with
`await request.arrayBuffer()` before it looks at the signature. Without a cap,
an anonymous caller could POST an arbitrarily large body and force the
allocation on every replica before verification. The cap bounds buffered bytes.
It does not move verification earlier: the HMAC is still computed over exactly
these bytes.

### What it does on receipt

All of this runs in one `ReadCommitted` transaction.

**Idempotency first.** `ariWebhookDelivery.createMany` with `skipDuplicates`
on `deliveryId`. A replay of the same delivery returns count 0 and the whole
event is a silent no-op. Ari retries, so this is routine. Reusing a delivery id
against a different `submission.ariSubmissionId` throws.

Then the maker's row is locked with `lockSubmissionUser`, so two decisions for
the same maker cannot race.

**`review.approved`** is the branch that moves money. It refuses if the
submission already has `creditsAwarded` set or is already `ACCEPTED`, recording
a `SUBMISSION_APPROVAL_ALREADY_SETTLED` audit row and bumping `ariLastSyncAt`.
It refuses a second time if the payload carries neither `approved_hours` nor
`approved_minutes` on a submission that has been through Ari, recording
`SUBMISSION_APPROVAL_WITHOUT_HOURS`. Both refusals leave the award alone.
Only `review.reverted` and `review.requeued` may move it afterwards.

If it proceeds it runs `assertSubmissionCanBeAwarded`, then awards
`creditsForHours(approvedHours ?? recordedHours)`.

The hours figure is the reviewer's, not ours. `hackatimeHours` is Hackatime's
cumulative total snapshotted at submit time. `approved_hours` is what the
reviewer counted for this ship, after any deflation. Paying our own number would
credit effort nobody approved and then push that inflated number to Unified,
where claiming more than was approved is its own problem. When the two disagree
by 0.05 or more, the maker's note gets an extra line saying what was counted
and what was tracked. If Ari sent no reason for the cut, the maker is told
straight that nobody wrote one down.

Every fallback here is `??` rather than `||`. A reviewer approving zero hours is
a real decision and automatic decisions arrive with zeroed hours, so `||`
would fall through to our own snapshot and pay out on a decision nobody earned
hours for.

**`review.changes` and `review.rejected`** set status `REJECTED` and write the
note, falling back to maker-facing copy when Ari sent no `note_to_maker`. No
credits move.

**`review.reverted` and `review.requeued`** call `reverseSubmissionCredits`,
which decrements `creditsBalance` by the full awarded amount and never clamps,
so a maker can go into debt. Then status returns to `SUBMITTED` and
`creditsAwarded` is nulled. If `assertSubmissionCanBeAwarded` throws a
`SubmissionAccountingError`, the submission is quarantined at `REJECTED` with
the reason rather than reopened, and the audit action becomes
`SUBMISSION_REQUEUE_QUARANTINED`.

**`ship.updated`** only bumps `ariLastSyncAt`.

**`review.fraud`** records the verdict on the submission
(`ariFraudVerdict`, `ariFraudTrustScore`, `ariFraudChecks`,
`ariFraudCheckedAt`). A `failed` verdict additionally logs at error level and
returns a `SUBMISSION_FRAUD_FAILED` audit payload, which puts it on the admin
attention panel. It never awards, reverses or changes the status of anything.
See `docs/ARI-FRAUD.md` for why.

An `unknown` event name, which is how the SDK surfaces anything Ari adds
later, is acked with a warning.

### After the transaction commits

`auditLog` writes the row, unless the transaction returned nothing. The
transaction's own `afterValue` wins where it carries more, which is how the
deflation reconciliation gets recorded.

`revalidatePath("/me")` runs on any audit row.

The Unified handoff runs only when the action is exactly `SUBMISSION_ACCEPTED`,
and only for finals. It is best effort after the commit: a failure lands in
`Submission.unifiedError` and never touches the award. That action string is a
contract with the handoff, so do not rename it to something more specific. Put
new detail in `afterValue`.

## Routes that move money, credits or an approval

**`POST /api/webhooks/ari`** is the only route in `app/api/` that touches
credits, and the only one that changes a review verdict. Auth is the HMAC, and
the credit branches are covered above.

Two things in it are worth not undoing. Idempotency runs before the switch, not
inside it, so a retried delivery is a no-op even for an event the switch does
not handle. And the approved hours come from the payload, not from our own
snapshot.

**`POST /api/orders`** creates a real-world artefact and sends the recipient an
email. It is behind `resolveAPIKeyContext` plus `isSameOrigin`.

`recipientName` is the legal name a passport is issued in, so it is PII. An
API-key caller supplied that name in the POST body and already receives the
recipient's email back, so it gets both. A session caller does not: the
response selects `recipientName` only when `hasPIIAccess(user.role)` is true,
which is SUPERADMIN.

**`POST /api/hackatime/unlink`** and **`POST /api/lapse/unlink`** cut a path
that leads to credits. Both are same-origin checked and rate limited, and both
write an audit row through `unlinkUser`. The signing-out route clears the
Hackatime and Lapse state cookies for the same reason: they outlive the session
that made them, so a leftover flow could otherwise be redeemed by the next
person to sign in on that browser.

## Test coverage

`tests/api-auth-coverage.test.ts` walks `app/api/` and fails CI for any route
that has no auth marker and is not in its `KNOWN_PUBLIC` map. The markers it
looks for are `getCurrentUser`, `createHandler`, `getServerSession` and
`timingSafeEqual`. Rate limiting does not count. When you add a route, either
give it one of those or add a line to that map saying why it is public.

`app/api/uploads/mint/route.test.ts` pins the 410.

`proxy.ts` only redirects pages. It does not 401 an unknown API route, which is
why that coverage test exists.