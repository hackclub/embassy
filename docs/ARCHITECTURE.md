# Architecture

How the standalone modules in `lib/` fit together, and why the security-relevant
ones are shaped the way they are. Source carries no comments, so this is where
the decisions live. `docs/API.md` holds the route inventory, `docs/FINDINGS.md`
holds known gaps, `DECISIONS.md` holds choices with their cost.

## The modules

One line each, grouped by what they do. Anything not listed here lives in a
directory module (`lib/pixel/`, `lib/email/`, `lib/services/`) or belongs to a
sibling area covered elsewhere.

**Configuration and process state**

| File | For |
| --- | --- |
| `env.ts` | Zod validation of `process.env` plus cross-field rules that only make sense in production. `assertEnv()` runs once at boot. |
| `flags.ts` | The `FEATURE_*` switches, read straight from the environment. |
| `brand.ts` | Display strings for the app's name. |
| `bypass.ts` | The local and preview authentication bypass identity, its gate, and the role it grants. |
| `constants.ts` | Shared limits, enum lists, labels and country data. |

**Authorisation and identity**

| File | For |
| --- | --- |
| `guards.ts` | `requireRole` / `requireAdminPage` / `requireSuperadminPage` for admin pages. |
| `roles.ts` | Role and org-role types, plus the display labels. The rank table and `hasRole` live in `lib/org.ts`. |
| `same-origin.ts` | The CSRF origin check shared by four POST routes. |
| `safe-next.ts` | Same-origin redirect targets for `?next=` params. |
| `client-ip.ts` | Whether forwarded headers may be believed, and the client IP derived from them. |
| `recipient-token.ts` | Issue, store, resolve and reveal the recipient magic-link token. |
| `ysws-context.ts` | Session and API-key resolution to a YSWS, with refusal logging. |

**Request plumbing**

| File | For |
| --- | --- |
| `http.ts` | `fetchWithTimeout` and `readBodyWithLimit`: one deadline and one allocation bound for every request. |
| `rate-limit.ts` | Redis quota with a Lua window script, plus an in-process fallback. |
| `redis.ts` | The shared ioredis client and the rate-limit key identity. |
| `request-id.ts` | Ambient request headers, request id, and client info for audit rows. |
| `logger.ts` | The pino instance and the paths it censors. |
| `audit.ts` | The audit trail writer, with email hashing and control-character stripping. |
| `sentry.ts` | Sentry init and the scoped capture helpers. |
| `sentry-redaction.ts` | The scrubber every Sentry payload passes through. |

**Images and storage**

| File | For |
| --- | --- |
| `avatar.ts` | Where a maker's avatar comes from, the host filter, and the redirect-following image fetch. |
| `slack-avatar.ts` | Slack avatars and display names via Cachet. |
| `r2.ts` | The R2 client and the single write path for uploaded images. |
| `r2-public-url.ts` | The public base for stored images, and rewriting loopback URLs. |
| `image-upload.ts` | Size-bounded body reads and the re-encode that every upload goes through. |
| `image-upload-handler.ts` | The `POST /api/uploads` request flow, with its dependencies injected. |
| `image-signature.ts` | Magic-byte MIME detection, so the recipient photo form trusts sniffed bytes rather than the declared type. Separate from the R2 path, which re-encodes with sharp instead. |
| `upload-prefixes.ts` | The allowed object prefixes, kept free of the image library. |
| `upload-cleanup.ts` | Finding and deleting unreferenced uploads. |

**Personal data**

| File | For |
| --- | --- |
| `pii.ts` | `maskEmail`, for pages with no session to gate on. |
| `split-street-address.ts` | Splitting a multi-line Hack Club address into two single-line columns. |

**Hackatime and Lapse**

| File | For |
| --- | --- |
| `hackatime.ts` | Hackatime OAuth, token storage, time reads and link audit events. |
| `lapse.ts` | Lapse OAuth with PKCE, token refresh and link audit events. |
| `lapse-links.ts` | Flattening journal lapse evidence into links for Ari. |
| `journal-lapse.ts` | Resolving chosen lapse ids into evidence, with partial resolution flagged. |
| `journal-time.ts` | Saving a journal entry and claiming only the newly-tracked Hackatime seconds. |
| `passport.ts` | Total tracked hours against the seven-hour passport requirement, cached for two minutes. |
| `streak.ts` | The seven-day streak view, cached for ten minutes. |
| `daily-streak.ts` | Pure streak arithmetic over a map of day to seconds. |
| `github.ts` | Repo metadata from the GitHub API, cached with stale-on-failure. |
| `double-dip.ts` | Finding a repo already approved under another YSWS programme. |

**Orders, shop and misc**

| File | For |
| --- | --- |
| `order-batches.ts` | Org-scoped batch queries and writes for passport orders. |
| `csv.ts` | The one CSV encoder, including the spreadsheet formula guard. |
| `waitlist.ts` | Insert-or-ignore on the waitlist email. |
| `helpers.ts` | `creditsForHours`, the Hackatime-hours-to-credits conversion. |
| `analytics-consent.ts` | The analytics consent cookie, read and written client-side. |
| `date-utils.ts` | Date and order-timeline formatting. |
| `scroll-lock.ts` | Reference-counted body scroll lock for modals and menus. |
| `security-headers.ts` | The Content-Security-Policy string `proxy.ts` applies. |
| `utils.ts` | Re-export of the `cn` class-name helper. |

## env.ts

Defends against an operator deploying a configuration that looks valid and is not.

The validators differ on one point, how strict to be. `secret()` is for
credentials we generate ourselves, so it enforces a real entropy floor of 32
bytes, 16 for the OAuth client secrets. `externalCredential()` is for
credentials whose format is decided by Ari, Loops, Airtable or Cloudflare, where
an entropy floor would break the integration, so it only rejects
placeholder-shaped values. `aesKeyBase64()` requires a canonical base64 string
decoding to exactly 16, 24 or 32 bytes, because AES-GCM accepts nothing else and
the alternative is a throw deep inside a request.

All three share `PLACEHOLDER_RE`, which rejects the literals that ship in
`.env.example`. That one is load-bearing. The example `AUTH_SECRET` is the string
`generate-with-openssl-rand-base64-32`, 36 characters, so a bare
`z.string().min(32)` accepts it. An operator who copies the example, fills in
everything else and deploys is running on a publicly-known JWE key, and
`AUTH_SECRET` is the key every session cookie is encrypted with. There is no
second factor behind it. Entropy is measured on the decoded length for hex and
canonical base64, and on the raw byte length otherwise, because
`Buffer.from(_, "base64")` silently drops characters it does not recognise and
would report a plausible-looking short length for a value that is not base64 at
all.

`validateEnv()` then applies the rules a per-field schema cannot express:

- `ADMIN_BYPASS` set in production is an issue, and `assertEnv()` throws.
- `FEATURE_AIRTABLE`, `FEATURE_EMAIL` and `FEATURE_ARI` each require their own
  credentials. Ari additionally needs all four R2 settings and a public image
  base that is not loopback, because Ari has to fetch thumbnails over the public
  internet.
- `PII_ENCRYPTION_KEY` is required whenever `FEATURE_RECIPIENT` is on or either
  third-party OAuth client id is set. The schema tolerates an empty value so
  local dev and CI can boot; this is where it becomes fatal. Without the check a
  production boot with no key passed startup and then failed on the first write
  inside `encryptPII`. Worse, `decryptPII` returns a value it could not parse as
  an encrypted envelope unchanged, so a legacy plaintext row comes back and is
  rendered as the recipient's own address.
- `DATABASE_URL` on a non-loopback host must carry `sslmode=require` or stronger,
  and `REDIS_URL` on a non-loopback host must use `rediss://`. Loopback is exempt
  so local dev and CI need no certificates.
- In production, `AUTH_URL` must be `https://`, because NextAuth runs with
  `trustHost` and derives the origin from `Host`.
- In production, `TRUST_PROXY` must be `true` or `1`.

That last one deserves spelling out. With `TRUST_PROXY` off, `clientIpFrom`
returns the constant `"unproxied"` for every caller, so all per-IP rate limits
collapse onto a single Redis key. One attacker then locks out every user, and no
limit can be exceeded by anyone individually.

## guards.ts

Defends against an admin page running its queries and serialising the results
into the RSC payload for any signed-in participant.

Next.js is explicit that a layout is not a security boundary. A layout that
hides or swaps a page does not stop the page running or stop its props appearing
in the payload. So the check has to sit with the data access, and it has to be
hard to forget. These three helpers are that point: one call, uniform behaviour,
and a redirect rather than a rendered denial card, so a refused page emits no
body at all.

Two admin pages used to open with a hand-written check, and both got it wrong.
`app/(admin)/admin/page.tsx` called `getCurrentUserWithRole()` and discarded the
result, and `app/(admin)/admin/raffle/page.tsx` had no check at all.

`ADMIN_HOME` is `/me`, not `/admin`. `/admin` is itself guarded, so pointing
there answers a PARTICIPANT with `307` to `/admin`, which asks the same question
again, and the browser ends up in an `ERR_TOO_MANY_REDIRECTS` loop. The "Admin
access required" card in `app/(admin)/layout.tsx` renders the denial correctly
and was never reached, because the page's redirect aborted the render first.
`/me` is a page every signed-in role can actually load, and it is the same
fallback `safeNext` uses.

## safe-next.ts

Defends against an open redirect through `?next=`.

The comparison is made through the URL parser, against a sentinel origin, not by
string prefix. Browsers treat `\` as `/` for special schemes, so a plain
`!raw.startsWith("//")` test lets `/\evil.com` through and a `Location` header
carrying that navigates to `https://evil.com/`. Comparing the parsed origin is
the check that an encoding or separator trick cannot defeat.

`/` and `//` are rejected before the parser runs, so it only ever sees plausible
candidates. `/welcome` is refused as a target, because redirecting there
re-asks the question forever. The result is re-emitted as `pathname + search +
hash` so backslashes and dot segments are already normalised.

Consumers: `app/(site)/welcome/page.tsx`, `app/auth/popup-close/page.tsx` and
`components/auth/use-popup-sign-in.ts`. Loosen this and the app becomes somewhere
to send a maker after they sign in, from a link on our own domain that survives a
casual look.

## same-origin.ts

Defends against CSRF on the cookie-authenticated POST routes.

### Which headers it trusts

| Header | Treatment |
| --- | --- |
| `Sec-Fetch-Site` | Trusted. A browser sets it and a page cannot forge it. `cross-site` is an immediate refusal. |
| `Origin` | Trusted, and its absence passes. |
| `Host` | Trusted as the anchor. |
| `X-Forwarded-Host`, `X-Forwarded-Proto` | Read only when `TRUST_PROXY` is on. |
| `request.url` | Used only as a fallback when there is no `Host` at all. |

The forwarded headers are the whole story. Behind Caddy they are set by the
proxy and describe the request as the outside world saw it. From a direct peer
they are whatever the caller typed. The two are indistinguishable from inside
the app, so the only safe rule is to believe them only when a proxy is known to be
in front. This check used to read them unconditionally, which let a caller send
`Origin: https://evil.com` alongside `X-Forwarded-Host: evil.com` and satisfy
it. A browser cannot set `X-Forwarded-Host` without a preflight the app does not
answer, so that was not reachable from a page. Any non-browser client can set it,
and so can the day CORS headers exist. That is a live CSRF bypass on
`/api/logout` and `/api/orders`.

Forwarded headers are comma-delimited lists with the client-facing entry first,
and only that first entry is read.

The anchor is `Host`, not `request.url`, because Next.js rebuilds `request.url`
from `AUTH_URL`. Behind the proxy the two name different origins and comparing
`Origin` to `request.url` refuses every legitimate request.

Absence of `Origin` passes, which is correct for same-origin form posts and for
API clients. Callers must pair this with a non-GET method, and all four routes
are POST. If there is no `Host` to anchor on, the request URL is used rather
than failing every such request closed.

### Which routes use it

- `POST /api/logout` (`app/api/logout/route.ts`)
- `POST /api/orders` (`app/api/orders/route.ts`)
- `POST /api/hackatime/unlink`
- `POST /api/lapse/unlink`

`POST /api/uploads` does not. It compares `Origin` against
`new URL(request.url).origin` inline, at the top of `handleImageUpload` in
`lib/image-upload-handler.ts`, and also refuses `Sec-Fetch-Site: cross-site`.
Because `request.url` is `AUTH_URL`-derived, that comparison names the internal
origin rather than the public one, so behind the proxy it is stricter than the
other four rather than looser. What covers it today is the session gate in
`proxy.ts`: `/api/uploads` is not a public path and starts with `/api/`, so an
unauthenticated caller never reaches the handler. `docs/FINDINGS.md` records this
as a latent inconsistency worth closing if the proxy gate ever changes.

## client-ip.ts

`isTrustedProxy()` reads `TRUST_PROXY` and accepts `true` or `1`.

`clientIpFrom()` returns the constant `"unproxied"` when the proxy is not
trusted. That is the safe default. Keying a rate limit on `X-Forwarded-For` with
the proxy off would let any caller mint a fresh bucket per request by sending a
different header value.

When the proxy is trusted, it takes the rightmost hop. That is the entry Caddy
appended, which the browser cannot influence. The leftmost entry is whatever the
client sent, so trusting it would reopen the spoofing hole. The value is
truncated to 64 characters.

Two consequences worth knowing. Rate limits are per IP only, so everyone behind
one school NAT or one carrier NAT shares a bucket. And if a CDN is ever put in
front of Caddy that appends to `X-Forwarded-For` rather than replacing it, the
rightmost hop becomes the CDN's address and every client shares a bucket again.
The right choice depends on the topology, so check it before changing the
topology.

`getClientIdentifier()` in `lib/redis.ts` appends a fixed `:ip` and deliberately
does not mix in User-Agent, which is client-controlled and would hand anyone a
fresh bucket on request.

## rate-limit.ts

Defends against an unauthenticated caller spending unbounded work on any endpoint.

Redis is the store. A Lua script increments the counter and arms the window on
the first hit, then returns count and remaining ttl, so a burst cannot race the
window open. The script also repairs a key whose ttl came back negative, which
happens if the key was restored from a snapshot taken between `INCR` and
`PEXPIRE`, or written by other tooling sharing the prefix. Left alone, the window
never closes and the counter grows without bound.

`failOpen` defaults to **false**. The flag used to be `failClosed`, which
defaulted to the opposite: a Redis blip silently removed the throttle from every
limit that had not opted in, and almost none had.

When the store is unreachable and `failOpen` is false, the limit is still
enforced, against an in-process map. Failing closed outright turns a blip into a
total outage. Enforcing per process means the ceiling during an outage is
`maxRequests` multiplied by the replica count, so the control degrades in
accuracy instead of disappearing. `degraded` on the result marks that path, and
`__resetLocalQuotas` exists for tests.

`RATE_LIMITS` is the named window table. A new endpoint needs a row here, or it
has no limit.

## recipient-token.ts

The recipient magic link is the only thing authorising `/recipient/[token]`,
which renders decrypted personal data. This file is the entire access-control
story for that surface.

A token is 32 CSPRNG bytes rendered as hex. It is stored twice: a SHA-256 hash
for lookup, and an AES-GCM ciphertext so the same link can be put in a second
email. Lookup matches the hash and compares against an expiry, and input over 256
characters is rejected before the query runs. Storing the token in the clear
would put a live bearer credential in the database, so the hash column is the one
that gets compared.

The TTL is 90 days. Long enough for a real overseas application, which asks for a
photo, a date of birth and an emergency contact. Short enough that a forwarded
or leaked URL stops working.

A NULL expiry is accepted, which covers rows written before the column existed.
Rejecting them would backdate a live order into an unusable state, and that is
worse than the gap it closes. Those tokens are bounded elsewhere instead:
`runRetentionPurge` in `lib/services/retention.ts` clears `recipientToken` and
`recipientTokenHash` once an order reaches DELIVERED, CANCELLED or ERROR and
passes the shipping window, after which no lookup can match.

`revealRecipientToken()` logs `recipient_token_decrypt_failed` and returns null.
Callers treat null as nothing to do and return quietly, so a rotated or wrong
`PII_ENCRYPTION_KEY` used to stop every transactional email with no signal
anywhere, and left tracking pages stale after a shipment was added.

## sentry-redaction.ts

Defends against shipping personal data to a third party.

Every Sentry hook runs through it: `beforeSend`, `beforeBreadcrumb`,
`beforeSendTransaction` and `beforeSendSpan`. What it does:

- Any key matching `sensitiveKey` becomes `[REDACTED]`. The pattern is broad on
  purpose and covers email, address, token, secret, cookie, authorisation, phone,
  postcode, date of birth, emergency contact, city, state, payload, body, query,
  args and forwarded or real IP.
- A key named `headers` is replaced with an empty object regardless of its
  contents. Credentials hide under arbitrary custom header names, so no allowlist
  by name is good enough.
- Strings are percent-decoded up to three times before matching. A malformed
  escape returns `[REDACTED]` rather than the raw value, and so does any value
  with a `%` still in it afterwards. Encoding is not a way to smuggle a secret
  past the pattern.
- URL-shaped keys go through `redactTelemetryUrl`, which drops userinfo, query
  and hash, rewrites `/recipient/<token>` and `/track/<token>` paths, and masks
  email addresses, 64-character hex digests and `wom_` keys.
- Other strings go through `redactText`, which discards anything that looks like
  JSON or carries a `token=`, `password=`, `secret=`, `code=`, `email=` or
  `name=` assignment outright, then replaces URLs, `Bearer` and `Basic`
  credentials, emails, `wom_` keys, hex digests and UUIDs.
- Recursion stops at depth 20 and a `WeakSet` catches cycles.
- A `user` object keeps only `id` and `role`.
- Copies go through `Object.defineProperty` so a payload key named `__proto__` or
  `constructor` cannot reach a prototype setter.

Loosen any of this and Sentry receives a copy of everything the app holds,
including minors' legal names, dates of birth, home addresses, recipient emails
and client IPs. `sendDefaultPii` is false in `lib/sentry.ts`, which stops the SDK
adding its own, but nothing stops a careless call site.

## pii.ts

`maskEmail` turns `jane.doe@example.com` into `j***@example.com`. The domain
survives because that is how a recipient tells a school address from a personal
one. The local part is cut to its first character. Anything without a usable local
part returns null rather than the raw value or a string that looks masked but is
not.

It has exactly one caller: `app/track/[token]/page.tsx`. That page is a public
bearer-token URL with no session and no user role, so it cannot use the
authorisation path. Everywhere else, recipient PII goes through `hasPIIAccess`
and `redactForRole` in `lib/org.ts`, applied at the query so the raw value never
reaches the browser.

Two branded types make that tier something the compiler enforces rather than
something twelve call sites remember. `PIIAccess` is a branded boolean, so
`hasPIIAccess(role)` is still assignable wherever a boolean is wanted and no
existing page breaks, but a bare `true` or a `hasRole(...)` result will not
satisfy `redactForRole`'s second argument. `PIIValue` is a branded string and
`piiValueFor(role, value)` is the only thing that mints one, returning null for
any role below SUPERADMIN, so a legal name is not interchangeable with a label
by accident. Both keep their runtime checks; the brands are on top of them, not
instead of them.

The two are not interchangeable. `redactForRole` renders the literal string
`withheld`, which says the value was withheld. Masking is context free: it says
nothing about whether this viewer was allowed to see it. Using `maskEmail` in
place of the role check on an authed page makes that page readable by anyone who
reaches it, and the output looks deliberate.

## HTML escaping in email

The only escaping helper in the app is the local `esc` at the top of
`lib/services/email.service.ts`, and every email template interpolates through
it. It escapes `&`, `<`, `>`, `"` and `'`, which is what stops a value such as
`Ada<img src=x onerror=...>` becoming markup in an email body, where there is no
sanitiser downstream and the recipient's mail client is the last thing between
the value and a script.

There was a second, identical `escHtml` in `lib/html-escape.ts` with no callers.
It is gone. Two copies of an escaping helper is a trap rather than redundancy:
the next person reaches for the exported one, and the day the two drift the
wrong one is the one in a template. If a second call site ever needs to escape
HTML, move `esc` out of `email.service.ts` and import it, rather than adding a
third spelling.

## security-headers.ts

`contentSecurityPolicy` builds the policy `proxy.ts` applies.

`httpsOrigin()` is the part that matters. An origin from configuration is only
accepted if it is `https`, carries no password, and has a hostname matching
`[a-z0-9.-]+`. That last test is host-only: a raw value with a space, a semicolon
or a quote in it could otherwise carry CSP delimiters out of the environment and
into the policy. A username is tolerated for the Sentry DSN and nothing else.

The policy itself: `default-src 'self'`, a per-request nonce with
`strict-dynamic` for scripts plus `unsafe-eval` only in development,
`object-src 'none'`, `base-uri 'self'`, `form-action 'self'` alongside
`auth.hackclub.com`, and `frame-ancestors 'none'`. `img-src` is the one
permissive list: the Hack Club asset hosts, GitHub and Google avatars, the Auth.js
default, and the configured image origin.

`proxy.ts` is the only consumer. It sets the policy as a request header so the
nonce reaches server components, and on the response it sets both the enforcing
header and the report-only copy. `next.config.ts` separately sets a baseline
header set on every response, including a `frame-ancestors 'none'` CSP. When
both land on one response the browser enforces the intersection, which here is
harmless because the full policy already says the same thing about framing.

`connect-src` stays at `'self'` plus the Sentry DSN origin. The same-origin
clause is what carries the Sentry browser tunnel: `tunnelRoute: "/monitoring"`
in `next.config.ts` makes the client POST its envelopes to that path, which the
Sentry rewrites to the ingest host. Ad-blockers cannot filter a first-party
URL, so this is the one reason client-side errors are not silently dropped. The
path has to sit in `PUBLIC_PATHS` in `proxy.ts`, because envelope traffic arrives
with no session cookie. The DSN origin is still in `connect-src` for the case
the SDK does not tunnel: only Sentry SaaS DSNs get a tunnel target, and a
self-hosted DSN would otherwise post straight to ingest from the browser.

## bypass.ts

A local and preview authentication bypass. `isAuthBypassEnabled()` returns false
whenever `NODE_ENV` is `production`, whatever the environment says, and warns
once on the console when it is on. `lib/env.ts` separately refuses to boot a
production process with `ADMIN_BYPASS` set at all. `lib/org.ts` only grants the
bypass identity when `AUTH_URL` is loopback.

`bypassRole()` defaults to `PARTICIPANT`. Reaching an admin surface under the
bypass takes a second, explicit opt-in via `ADMIN_BYPASS_ROLE`. The permissive
case used to be the default case, so flipping `ADMIN_BYPASS` on anywhere handed
over the highest role in the app.

If this ever runs in production the app has no authentication at all: admin
pages, the dashboard and every action are open. `NODE_ENV`, the boot-time check
in `lib/env.ts` and the loopback `AUTH_URL` test in `lib/org.ts` each refuse it
independently, so all of them would have to fail at once.

## r2.ts and the upload path

`getR2Config()` returns null unless `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and a public base are all present, and
`isR2Enabled()` is that being non-null. Missing configuration is a 503, not a
silent local write.

The public base comes from `r2-public-url.ts`: `R2_PUBLIC_URL` if set, otherwise
`AUTH_URL` with `/api/images` appended. The default is therefore that images are
served back through the app, not off a public bucket.

The client is memoised per account id on `globalThis`. The AWS SDK keeps a
connection pool inside the client, so constructing one per request paid a fresh
TLS handshake on every upload and every image GET, and threw the pool away each
time. It is not torn down after a request either, for the same reason.

### The write path

`POST /api/uploads` runs `handleImageUpload`, with the session, the feature check,
both quota checks and the store all injected.

1. Origin and `Sec-Fetch-Site` checked inline (see `same-origin.ts` above).
2. Session required, R2 configured required.
3. `content-type` must be exactly `application/octet-stream`, and the
   `x-upload-prefix` header must be one of `thumbnails`, `journals`, `shop`.
4. IP quota, then per-user quota. `storeImageUpload` is only reached after both
   reservations.
5. `readImageBody` reads the stream. A declared `content-length` that is
   non-numeric or over 5 MiB is refused without reading. Otherwise the body is
   streamed into a fixed 5 MiB buffer and cancelled at 15 seconds. `formData()`
   and `arrayBuffer()` are not used anywhere on this path, because both allocate
   whatever the client says the body is.
6. `normalizeImage` re-encodes. sharp decodes with a 20 megapixel limit,
   `failOn: "warning"`, first page only, and requires the format to be png,
   jpeg, webp, gif, or heif with AV1 compression. The output is webp at quality
   85 with a 10 second timeout, re-checked against the 5 MiB cap. The original
   bytes are never published, so a polyglot or a payload hidden in EXIF does not
   survive.
7. The key is `prefix/userId/uuid.webp`, with the user id checked against
   `[a-zA-Z0-9_-]+` and the prefix re-checked server-side. The uuid is random, so
   a key cannot be chosen.
8. The PUT sets `ContentType: image/webp` from the re-encoded bytes rather than
   from anything the client said, `ContentDisposition: inline`, a one-year
   immutable `Cache-Control`, and `IfNoneMatch: "*"` so an existing key is never
   overwritten. The request is signed with SigV4 by the SDK using the R2 key pair
   and aborts after 15 seconds. No presigned URL is issued and no credential
   reaches a client.

### The read path

`GET /api/images/[prefix]/[userId]/[file]` rate limits, validates the prefix
against `UPLOAD_PREFIXES`, the user id against `[a-zA-Z0-9_-]+` and the filename
against 32 hex characters plus `.webp`, then derives the key from those three
validated segments. `If-None-Match` is passed through to R2 so a revalidation can
answer 304.

`upload-cleanup.ts` walks a prefix and collects keys older than seven days that
no row references. Its key pattern is built from `UPLOAD_PREFIXES` rather than
hardcoded, because a stale hardcoded list stops matching and the run then reports
zero candidates, which reads exactly like "nothing to clean". Apply mode refuses
to run unless writes are paused.

## avatar.ts

`isFetchableImageUrl` is two gates: the scheme must be `http` or `https`, and the
hostname must pass `isPubliclyFetchableHost`.

The host filter strips an optional port and IPv6 brackets, then runs a bare host
through the URL parser so the decimal, octal and hex spellings of an IPv4 address
collapse to the dotted quad that will actually be dialled. Without that step
`2130706433`, `0x7f.0.0.1`, `127.1` and `0177.0.0.1` are all opaque hostnames and
all pass.

Blocked IPv4: `0/8`, `10/8`, `172.16` to `172.31`, `192.168/16`, `100.64` to
`100.127` (carrier-grade NAT, common in container and CI networks), `127/8`, and
`169.254.0.0/24`. That last one is the cloud metadata range: on AWS, GCP, Azure,
DigitalOcean and Alibaba, `169.254.169.254` serves instance credentials and, on
GCP, the project's access token to anything that can make an HTTP request from
inside the instance. Anything from `224` up is refused, covering multicast,
reserved and broadcast. `localhost` and `*.localhost` are refused.

Blocked IPv6: `::/96` and `::ffff:0:0/96` are judged by the IPv4 address in their
low 32 bits, since that is what the socket layer dials. The low 32 bits are one
address, not two, so `::ffff:172.32.0.1` is read as `172.32` and passes. Also
`fc00::/7`, `fe80::/10` and `ff00::/8`. Anything that will not parse is refused;
this filter is on attacker-influenced input, so ambiguity fails closed.

The port must never change the verdict. The gap that rule closes was literally
`localhost:6379`.

`fetchPublicImage` follows redirects by hand with `redirect: "manual"` and
re-runs the same check on every hop, up to four, with one deadline for the whole
chain. Handing redirects to `redirect: "follow"` gives the runtime permission to
chase a `Location` to any host, so a perfectly public first hop could answer
`302` pointing at `169.254.169.254` and the metadata request would still be made.
Nothing is trusted merely for having come out of our own database.

### The limitation

`isFetchableImageUrl` checks the hostname. It does not check where that hostname
resolves, and a hostname that is not an IP literal is deliberately allowed.

Deciding whether a name is safe means resolving it, and every answer a resolver
gives can be a different answer at connect time. That is DNS rebinding, and it
defeats a blocklist of domains exactly as completely as it defeats a blocklist of
resolved addresses. A list of known-good CDN names would also break the moment
Hack Club ID moved its avatar host, which turns a defence into an outage.

So this is a cheap first filter. It removes the addresses reachable with no name
resolution at all, which are the ones an attacker tries first and the ones a
misconfiguration exposes by accident. Anything it misses is a gap, and closing
it properly means pinning the resolved address to the connection or routing
through an egress proxy. `docs/FINDINGS.md` records this as a known limitation.

The same reasoning is why `slackAvatarUrl` embeds Cachet's `/r` redirect form
directly, and why `avatarRevision` derives a cache-buster from the upstream URL
rather than a timestamp: both are scoped to one specific source, so the year-long
`Cache-Control` on `/api/avatar` is true rather than a lie.

## creditsForHours

`lib/helpers.ts` has one function. It takes Hackatime's cumulative hours and
returns `floor(hours * CREDITS_PER_HOUR)`, or 0 for anything it will not pay
for: null, a negative, a non-finite, or more than `MAX_REVIEWABLE_HOURS`.

- `CREDITS_PER_HOUR` is `10` and `MAX_REVIEWABLE_HOURS` is `2_000`, so the most
  one award can be is 20,000 credits. Both are in `lib/constants.ts`.
- The input is not chosen here. `hours` is Hackatime's cumulative total, written
  verbatim at submit time, so it is upstream data. `creditsForHours` has one
  caller, `app/api/webhooks/ari/route.ts`, applied to `approvedHours ??
  recordedHours`, plus `scripts/settle-approved.ts`.
- The ceiling was originally `100_000`, which bounded nothing. It permitted an
  award of 1,000,000 credits, and both `CreditTransaction.amount` and
  `User.creditsBalance` are Postgres `integer`, so the column would not have
  rejected it either. 100,000 hours is 11.4 years of continuous waking life.
- A figure above the ceiling pays **zero**, and does not throw. Throwing is the
  failure the clamp existed to prevent: the call sits inside the Ari webhook
  transaction, so a throw rolls back the delivery receipt as well as the award
  and Ari retries the same approval with no terminal state. Zero commits the
  receipt, marks the submission accepted with `creditsAwarded: 0`, and is
  visible to a human in a way that 20,000 credits for a nonsense number is not.
  `DECISIONS.md` D1.24 has the full reasoning and the cost.

## ysws-context.ts

`resolveAPIKeyContext` has two branches, an API key and a session, and both end
at the same `denied` helper on failure.

`denied` logs to pino with the reason, the `yswsId` when it is known, the client
IP and the user agent, then returns. Every refusal used to collapse into a bare
`null` and a 401, which is indistinguishable from "no such key" and leaves nothing
to investigate when someone is probing keys or replaying a rotated one.

### Key material is never logged

Not the value, not a prefix of it, not a hash of it. Only the branch that refused
it and the IP. `getClientIdentifier` and `redis.ts` follow the same rule, and
`lib/sentry-redaction.ts` redacts `wom_` keys from anything that does reach
Sentry.

### Which branches write an audit row

A durable `AuditLog` row is written only when the presented key was recognised,
that is when a `yswsId` is known. That is an attributable event with a known
actor.

The branches that write no row, and log to pino only:

| Reason | Why |
| --- | --- |
| `malformed_key` | Key does not start with `wom_` or is too short. Nothing recognised it. |
| `unknown_key` | Prefix matched nothing, or nothing verified. Nothing recognised it. |
| `no_credentials` | No session and no bypass, or a session that resolved to no user. |
| `insufficient_role` | A demoted user keeps their `OrgMember` row, so membership alone is not revocation. The session branch needs the same role gate as the API key branch. |
| `no_org_membership` | The user has no org row at all. |

A row per attempt is a database write amplifier reachable without credentials,
which is exactly the shape of a denial-of-service primitive. The audit write
itself is best effort: a failure is swallowed so an audit problem can never turn
a refused request into a 500.

`touchApiKeyLastUsed` throttles to once per five minutes. A failed write is
logged as `api_key_last_used_write_failed` and the request carries on, because a
bookkeeping column is not worth rejecting a valid API call over. That is a
deliberate difference from the audit write above: the audit row is what makes a
denied request answerable afterwards, where `apiKeyLastUsed` is a convenience.

## Order scoping in order-batches.ts

The pattern recurs across the batch tools, so it is worth stating. `OrgScope` is a
required argument rather than a default, so a batch function added later cannot
silently inherit every org. Forgetting to scope is a type error instead of a data
leak.

`null` means unrestricted and is only ever produced for a SUPERADMIN or the local
bypass identity. An empty array is a real scope that matches nothing, which is
what makes a non-member admin fail closed rather than fall through to
unrestricted.

`scopeFragment` is a boolean flag rather than two divergent statements, so the
org ids stay bound parameters and never reach the SQL text. The first parameter
binds `true` when unrestricted, and `TRUE OR <anything>` is true in SQL's
three-valued logic, so an unrestricted caller keeps every row while a scoped one
is filtered. `?? []` guarantees the array parameter is never null, so an empty
scope compares `= ANY('{}')` to false (no rows) rather than to NULL (unknown,
which would pass a WHERE clause).

Reads and writes both take the scope, and `passportOrdersInBatch` applies it on
`PassportOrder."orgId"` beside the join rather than trusting the caller to have
filtered, because `batchId` is attacker-supplied.

`scopeFragment` takes the qualified column as an argument and interpolates it
with `Prisma.raw`, so the qualification is part of the expression rather than
something a caller appends afterwards. The type of that argument is a union of
the three legal spellings (`"PassportOrder"."orgId"`, `"p"."orgId"`,
`"po"."orgId"`), so a caller cannot interpolate an arbitrary identifier. It used
to emit a bare `"orgId"` and expect each caller to append its own qualifier,
which produced `... ) ON "PassportOrder"."orgId"` in three of the four queries
and left the fourth relying on `"orgId"` happening to be unambiguous. Three
statements did not parse and threw on every call.

`OrderBatch` has no `orgId` of its own, which is the design question underneath
the syntax. A batch spans whatever orders were put in it, so a batch can hold
orders from two orgs at once, and there is no single org to scope the batch row
by. The tools therefore scope on the joined orders:

| Function | Scopes on | Consequence |
| --- | --- | --- |
| `listPassportBatches` | `po."orgId"` through a LEFT JOIN | A mixed batch is listed for both orgs, with `orderCount` counting only the caller's own orders. Two admins see different counts for the same batch. |
| `passportOrdersInBatch` | `p."orgId"` | A scoped admin acting on a mixed batch changes only their own org's orders. The other org's orders sit in the same batch untouched, which is the safe direction. |
| `deletePassportBatch` | negates the same predicate | A scoped admin cannot delete a mixed batch at all, because releasing it would release the other org's orders. |
| `createPassportBatch` | `PassportOrder."orgId"` | A scoped admin cannot form a mixed batch, and cannot take an order out of one that already exists. |

So the leak is bounded: nobody outside an org can see, move, or delete an order,
and the only oddity is cosmetic, a `orderCount` that is relative to the viewer.
The alternative, giving `OrderBatch` an `orgId` and a foreign key, would make
mixed batches impossible at the schema level, at the cost of a migration and of
a rule that a superadmin can no longer batch across orgs. See
`docs/FINDINGS.md` for the open question about whether that trade is worth
making.