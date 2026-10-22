# Architecture

How the standalone modules in `lib/` fit together. `docs/API.md` holds the route inventory.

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

**Hackatime**

| File | For |
| --- | --- |
| `hackatime.ts` | Hackatime OAuth, token storage, time reads and link audit events. |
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

`secret()` is for credentials we generate, with a 32-byte entropy floor (16 for OAuth client secrets). `externalCredential()` is for Ari, Loops, Airtable and Cloudflare formats, where a floor would break the integration. It only rejects placeholder-shaped values. `aesKeyBase64()` requires canonical base64 decoding to 16, 24 or 32 bytes. All three share `PLACEHOLDER_RE`, which rejects the literals in `.env.example`. The example `AUTH_SECRET` is `generate-with-openssl-rand-base64-32` (36 chars), so a bare `z.string().min(32)` accepts it. That key encrypts every session cookie. Entropy is measured on decoded length for hex and canonical base64, raw byte length otherwise, because `Buffer.from(_, "base64")` silently drops unrecognised chars.

`validateEnv()` covers what per-field schemas cannot:

- `ADMIN_BYPASS` set in production throws at boot.
- `FEATURE_AIRTABLE`, `FEATURE_EMAIL`, `FEATURE_ARI` each require their credentials. Ari also needs all four R2 settings plus a non-loopback public image base, since Ari fetches thumbnails over the public internet.
- `PII_ENCRYPTION_KEY` is required when `FEATURE_RECIPIENT` is on or either OAuth client id is set. Empty is tolerated by the schema so dev and CI boot. Without this check, production boots then fails on the first `encryptPII` write. `decryptPII` returns an unparsable envelope unchanged, so a legacy plaintext row renders as the real address.
- Non-loopback `DATABASE_URL` needs `sslmode=require` or stronger. Non-loopback `REDIS_URL` needs `rediss://`. Loopback is exempt for dev and CI.
- Production `AUTH_URL` must be `https://`, since NextAuth uses `trustHost` and derives origin from `Host`.
- Production `TRUST_PROXY` must be `true` or `1`. With it off, `clientIpFrom` returns `"unproxied"` for everyone. All per-IP limits collapse onto one Redis key. One attacker locks out all users.

## guards.ts

A layout is not a security boundary. A layout that hides a page does not stop the page running or its props reaching the RSC payload. So the check sits with data access. One call, uniform behaviour, redirect rather than a denial card, so a refused page emits no body. Two pages got this wrong before: `app/(admin)/admin/page.tsx` called `getCurrentUserWithRole()` and discarded the result, `app/(admin)/admin/raffle/page.tsx` had no check. `ADMIN_HOME` is `/me`, not `/admin`. `/admin` is guarded, so pointing there answers a PARTICIPANT with `307` to `/admin`, which asks again. The browser loops with `ERR_TOO_MANY_REDIRECTS`. The denial card in `app/(admin)/layout.tsx` was never reached because the redirect aborted render first.

## safe-next.ts

Comparison goes through the URL parser against a sentinel origin, not a string prefix. Browsers treat `\` as `/` for special schemes. A plain `!raw.startsWith("//")` test lets `/\evil.com` through, and that `Location` navigates to `https://evil.com/`. `/` and `//` are rejected before parsing. `/welcome` is refused, since redirecting there re-asks forever. Output is re-emitted as `pathname + search + hash`, so backslashes and dot segments are normalised. Consumers: `app/(site)/welcome/page.tsx`, `app/auth/popup-close/page.tsx`, `components/auth/use-popup-sign-in.ts`.

## same-origin.ts

| Header | Treatment |
| --- | --- |
| `Sec-Fetch-Site` | Trusted. Browser-set, unforgeable from a page. `cross-site` is an immediate refusal. |
| `Origin` | Trusted, and its absence passes. |
| `Host` | Trusted as the anchor. |
| `X-Forwarded-Host`, `X-Forwarded-Proto` | Read only when `TRUST_PROXY` is on. |
| `request.url` | Fallback only when no `Host` exists. |

Behind Caddy the forwarded headers describe the outside world. From a direct peer they are whatever the caller typed. The two look identical from inside the app. So believe them only with a known proxy in front. This check once read them unconditionally: `Origin: https://evil.com` plus `X-Forwarded-Host: evil.com` satisfied it. Only the first forwarded entry is read, since the lists are comma-delimited with the client-facing entry first. The anchor is `Host`, not `request.url`, because Next.js rebuilds `request.url` from `AUTH_URL` and the two differ behind the proxy. Missing `Origin` passes for same-origin form posts and API clients. All four routes are POST. With no `Host`, the request URL is used rather than failing closed.

Routes: `POST /api/logout` (`app/api/logout/route.ts`), `POST /api/orders` (`app/api/orders/route.ts`), `POST /api/hackatime/unlink`. `POST /api/uploads` is separate. It compares `Origin` against `new URL(request.url).origin` inline at the top of `handleImageUpload` in `lib/image-upload-handler.ts`, plus refuses `Sec-Fetch-Site: cross-site`. That names the internal origin behind the proxy, so it is stricter than the other three. What covers it is the session gate in `proxy.ts`: `/api/uploads` is not public and starts with `/api/`, so unauthenticated callers never reach the handler. That is a latent inconsistency if the proxy gate ever changes.

## client-ip.ts

`isTrustedProxy()` accepts `true` or `1`. `clientIpFrom()` returns `"unproxied"` with no trusted proxy. Keying a limit on `X-Forwarded-For` while untrusted lets any caller mint a fresh bucket per request. With a trusted proxy it takes the rightmost hop, the entry Caddy appended. The leftmost entry is client-controlled. Values truncate to 64 chars. Limits are per IP only, so one school or carrier NAT shares a bucket. If a CDN is ever placed in front of Caddy and appends rather than replaces, the rightmost hop becomes the CDN address and everyone shares a bucket again. Check topology before changing it. `getClientIdentifier()` in `lib/redis.ts` appends `:ip` and never mixes in User-Agent, which would hand out a fresh bucket per request.

## rate-limit.ts

Redis is the store. A Lua script increments and arms the window on first hit, returning count plus remaining ttl, so a burst cannot race the window open. It also repairs keys with negative ttl (snapshot restore between `INCR` and `PEXPIRE`, or foreign tooling sharing the prefix). Left alone, the window never closes. `failOpen` defaults to false. The old `failClosed` flag defaulted the other way: a Redis blip silently removed every limit that had not opted in. On store failure with `failOpen: false`, limits still enforce against an in-process map. Failing closed outright turns a blip into an outage. Per-process enforcement caps the outage ceiling at `maxRequests` times replica count. `degraded` marks that path. `__resetLocalQuotas` exists for tests. `RATE_LIMITS` is the named window table. A new endpoint needs a row or it has no limit.

## recipient-token.ts

The magic link is the whole access control for `/recipient/[token]`, which renders decrypted personal data. Tokens are 32 CSPRNG bytes as hex. Stored twice: SHA-256 hash for lookup, AES-GCM ciphertext so the link can be re-emailed. Lookup matches hash plus expiry. Input over 256 chars is rejected pre-query. Cleartext storage would put a live bearer credential in the database. TTL is 90 days. Long enough for an overseas application (photo, birth date, emergency contact). Short enough that a leaked URL dies. NULL expiry is accepted for rows written before the column existed. Rejecting them would brick live orders. Those tokens are bounded by `runRetentionPurge` in `lib/services/retention.ts`, which clears both token columns once an order passes the shipping window in DELIVERED, CANCELLED or ERROR. `revealRecipientToken()` logs `recipient_token_decrypt_failed` and returns null. Callers treat null as nothing to do. A rotated or wrong `PII_ENCRYPTION_KEY` used to halt every transactional email with no signal and leave tracking pages stale after shipment.

## sentry-redaction.ts

Every Sentry hook (`beforeSend`, `beforeBreadcrumb`, `beforeSendTransaction`, `beforeSendSpan`) passes through it. Keys matching `sensitiveKey` become `[REDACTED]`: email, address, token, secret, cookie, authorisation, phone, postcode, birth date, emergency contact, city, state, payload, body, query, args, forwarded and real IP. A key named `headers` is replaced with `{}` regardless of contents, since credentials hide under custom names. Strings are percent-decoded up to three times before matching. Malformed escapes and leftover `%` return `[REDACTED]`. URL-shaped keys go through `redactTelemetryUrl`: drops userinfo, query and hash, rewrites `/recipient/<token>` and `/track/<token>`, masks emails, 64-char hex digests and `wom_` keys. Other strings go through `redactText`: drops JSON-looking values and `token=` / `password=` / `secret=` / `code=` / `email=` / `name=` assignments, then replaces URLs, `Bearer` / `Basic` credentials, emails, `wom_` keys, hex digests, UUIDs. Recursion stops at depth 20 with a `WeakSet` for cycles. `user` keeps only `id` and `role`. Copies use `Object.defineProperty` so `__proto__` and `constructor` keys cannot reach a prototype setter. `sendDefaultPii` is false in `lib/sentry.ts`, but nothing stops a careless call site.

## pii.ts

`maskEmail` turns `jane.doe@example.com` into `j***@example.com`. The domain survives so a recipient can tell school from personal. The local part keeps its first char. Anything without a usable local part returns null, never the raw value. One caller: `app/track/[token]/page.tsx`. That page is a public bearer-token URL with no session, so it cannot use the role path. Everywhere else, `hasPIIAccess` and `redactForRole` in `lib/org.ts` apply at the query, so raw values never reach the browser. Two branded types enforce the tier at compile time. `PIIAccess` is a branded boolean: `hasPIIAccess(role)` fits where a boolean fits, but a bare `true` or `hasRole(...)` result does not satisfy `redactForRole`. `PIIValue` is a branded string minted only by `piiValueFor(role, value)`, null for any role below SUPERADMIN. The runtime checks stay underneath. `redactForRole` renders the literal `withheld`, which states the value was withheld. Masking is context free and says nothing about permission. Swapping `maskEmail` into an authed page makes that page readable by anyone who reaches it, and the output looks deliberate.

## HTML escaping in email

The only escaping helper is the local `esc` at the top of `lib/services/email.service.ts`. Every template interpolates through it. It escapes `&`, `<`, `>`, `"` and `'`. That stops `Ada<img src=x onerror=...>` becoming markup in a body with no downstream sanitiser. A second copy, `escHtml` in `lib/html-escape.ts`, had no callers and is gone. Two copies are a trap: the next person reaches for the exported one, and the day they drift the wrong one lands in a template. If a second call site needs escaping, move `esc` out and import it.

## security-headers.ts

`contentSecurityPolicy` builds the policy `proxy.ts` applies. `httpsOrigin()` accepts a configured origin only if `https`, no password, hostname matching `[a-z0-9.-]+`. That test is host-only: a value with a space, semicolon or quote could carry CSP delimiters into the policy. A username is tolerated for the Sentry DSN only. Policy: `default-src 'self'`, per-request nonce with `strict-dynamic` plus `unsafe-eval` in dev only, `script-src-elem 'self'` and the nonce so Cloudflare's edge-injected email protection can load without allowing third-party scripts, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` plus `auth.hackclub.com`, `frame-ancestors 'none'`. `img-src` is the permissive list: Hack Club asset hosts, GitHub and Google avatars, the Auth.js default, the configured image origin. `proxy.ts` sets the policy as a request header so the nonce reaches server components, plus enforcing and report-only copies on the response. `next.config.ts` sets baseline headers including `frame-ancestors 'none'`; the browser enforces the intersection, which is harmless here. `connect-src` stays `'self'` plus the Sentry DSN origin. `'self'` carries the browser tunnel: `tunnelRoute: "/monitoring"` in `next.config.ts` POSTs envelopes first-party so ad-blockers cannot drop them. The path must sit in `PUBLIC_PATHS` in `proxy.ts` since envelopes arrive cookieless. The DSN origin stays listed for self-hosted DSNs, which post straight to ingest.

## bypass.ts

Local and preview bypass only. `isAuthBypassEnabled()` returns false whenever `NODE_ENV` is production and warns once on console when on. `lib/env.ts` refuses to boot production with `ADMIN_BYPASS` set at all. `lib/org.ts` grants the bypass identity only when `AUTH_URL` is loopback. `bypassRole()` defaults to PARTICIPANT. Admin surfaces need a second opt-in via `ADMIN_BYPASS_ROLE`. The permissive case used to be the default, so flipping the flag handed over the highest role. If this ever runs in production there is no auth at all. Three independent refusals (`NODE_ENV`, boot check, loopback test) would all have to fail at once.

## r2.ts and the upload path

`getR2Config()` returns null unless `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and a public base are all present. `isR2Enabled()` is that check. Missing config is a 503, not a silent local write. The public base comes from `r2-public-url.ts`: `R2_PUBLIC_URL` if set, else `AUTH_URL` plus `/api/images`. Images serve through the app by default, not off a public bucket. The client is memoised per account id on `globalThis`. The SDK holds a connection pool, so per-request construction paid a fresh TLS handshake each time. It is never torn down per request.

`POST /api/uploads` runs `handleImageUpload` with session, feature check, quotas and store injected:

1. Origin and `Sec-Fetch-Site` checked inline.
2. Session required, R2 required.
3. `content-type` must be exactly `application/octet-stream`. `x-upload-prefix` must be `thumbnails`, `journals` or `shop`.
4. IP quota, then per-user quota. `storeImageUpload` runs only after both.
5. `readImageBody` streams into a fixed 5 MiB buffer, cancelled at 15 seconds. Non-numeric or over-limit `content-length` is refused unread. No `formData()` or `arrayBuffer()`, since both allocate whatever the client claims.
6. `normalizeImage` re-encodes via sharp: 20 megapixel limit, `failOn: "warning"`, first page only, png/jpeg/webp/gif/heif-with-AV1 only. Output is webp quality 85 with a 10s timeout, re-checked against 5 MiB. Original bytes are never published, so polyglots and EXIF payloads do not survive.
7. Key is `prefix/userId/uuid.webp`. User id must match `[a-zA-Z0-9_-]+`, prefix is re-checked server-side. Random uuid, so keys cannot be chosen.
8. PUT sets `ContentType: image/webp` from the bytes (never the client), `ContentDisposition: inline`, one-year immutable `Cache-Control`, `IfNoneMatch: "*"` so keys are never overwritten. SigV4 via the R2 key pair, abort at 15s. No presigned URLs, no credentials to clients.

`GET /api/images/[prefix]/[userId]/[file]` rate limits, validates prefix against `UPLOAD_PREFIXES`, user id against `[a-zA-Z0-9_-]+`, filename against 32 hex chars plus `.webp`, then derives the key. `If-None-Match` passes through for 304s. `upload-cleanup.ts` collects keys older than seven days with no referencing row. Its pattern is built from `UPLOAD_PREFIXES`, not hardcoded, since a stale list reports zero candidates, which reads as "nothing to clean". Apply mode refuses to run unless writes are paused.

## avatar.ts

`isFetchableImageUrl` has two gates: scheme `http`/`https`, and hostname passing `isPubliclyFetchableHost`. The filter strips ports and IPv6 brackets, then runs bare hosts through the URL parser so decimal, octal and hex IPv4 spellings collapse to the dotted quad actually dialled. Without that, `2130706433`, `0x7f.0.0.1`, `127.1` and `0177.0.0.1` all pass as opaque names. Blocked IPv4: `0/8`, `10/8`, `172.16` to `172.31`, `192.168/16`, `100.64` to `100.127` (carrier-grade NAT, common in containers and CI), `127/8`, `169.254.0.0/24` (cloud metadata: instance credentials on AWS, GCP, Azure, DigitalOcean, Alibaba). `224` and up is refused (multicast, reserved, broadcast). `localhost` and `*.localhost` refused. Blocked IPv6: `::/96` and `::ffff:0:0/96` judged by their low 32 bits, plus `fc00::/7`, `fe80::/10`, `ff00::/8`. Unparsable input is refused. The port never changes the verdict. That rule closes `localhost:6379`. `fetchPublicImage` follows redirects by hand (`redirect: "manual"`), re-checking every hop, max four, one deadline for the chain. `redirect: "follow"` would let a public first hop `302` to `169.254.169.254`. Nothing from our own database is trusted on that account.

Limitation, stated plainly. The check covers the hostname, not where it resolves. A non-IP hostname is allowed. Resolving safely means pinning the resolved address to the connection or routing through an egress proxy, since any resolver answer can change by connect time (DNS rebinding). So this is a cheap first filter. It removes addresses reachable with no resolution, the ones tried first and the ones misconfigurations expose. Related: `slackAvatarUrl` embeds Cachet's `/r` redirect form directly, and `avatarRevision` derives its cache-buster from the upstream URL rather than a timestamp, so the year-long `Cache-Control` on `/api/avatar` holds.

## creditsForHours

`lib/helpers.ts` holds one function: `floor(hours * CREDITS_PER_HOUR)`, or 0 for null, negative, non-finite, or above `MAX_REVIEWABLE_HOURS`. `CREDITS_PER_HOUR` is `10`, `MAX_REVIEWABLE_HOURS` is `2_000`, so the max award is 20,000 credits. Both live in `lib/constants.ts`. `hours` is Hackatime's cumulative total, written verbatim at submit time. One caller applies it to `approvedHours ?? recordedHours`: `app/api/webhooks/ari/route.ts`, plus `scripts/settle-approved.ts`. The ceiling was once `100_000`, which bounded nothing: a 1,000,000-credit award, inside Postgres `integer` columns that would not have rejected it. 100,000 hours is 11.4 years of continuous waking life. Above the ceiling pays zero, not a throw. The call sits inside the Ari webhook transaction, so a throw rolls back the delivery receipt and Ari retries with no terminal state. Zero commits the receipt, marks the submission accepted with `creditsAwarded: 0`, and reads as wrong to a human in a way 20,000 credits for a nonsense number does not.

## ysws-context.ts

`resolveAPIKeyContext` has an API-key branch and a session branch, both ending at `denied` on failure. `denied` logs reason, `yswsId` when known, client IP and user agent to pino, then returns. Bare `null` plus 401 used to be the whole signal. That hid probing and rotated-key replays. Key material is never logged. Not the value, not a prefix, not a hash. Only the branch and the IP. `getClientIdentifier` and `redis.ts` follow the same rule, and `lib/sentry-redaction.ts` redacts `wom_` keys. A durable `AuditLog` row is written only when the presented key was recognised (a `yswsId` is known). Pino-only otherwise:

| Reason | Why |
| --- | --- |
| `malformed_key` | No `wom_` prefix or too short. Nothing recognised it. |
| `unknown_key` | Prefix matched nothing, or nothing verified. |
| `no_credentials` | No session and no bypass, or a session with no user. |
| `insufficient_role` | A demoted user keeps their `OrgMember` row, so membership alone is not revocation. |
| `no_org_membership` | No org row at all. |

A row per unauthenticated attempt is a write amplifier reachable without credentials. The audit write is best effort: failure is swallowed so an audit problem never turns a refusal into a 500. `touchApiKeyLastUsed` throttles to once per five minutes. Its write failure logs `api_key_last_used_write_failed` and the request continues. Bookkeeping is not worth rejecting a valid call over. The audit row is different. It is what makes a denial answerable afterwards.

## Order scoping in order-batches.ts

`OrgScope` is required, never defaulted, so a later batch function cannot silently inherit every org. Forgetting it is a type error, not a leak. `null` means unrestricted and only comes from SUPERADMIN or the local bypass. An empty array is a real scope matching nothing, so a non-member admin fails closed. `scopeFragment` is a boolean flag, not two divergent statements, so org ids stay bound parameters. The first parameter binds `true` when unrestricted; `TRUE OR <anything>` is true in three-valued logic. `?? []` keeps the array non-null, so empty scope compares `= ANY('{}')` to false (no rows) rather than NULL (unknown, which passes WHERE). Reads and writes both take the scope. `passportOrdersInBatch` applies it on `PassportOrder."orgId"` beside the join, since `batchId` is attacker-supplied. The column argument interpolates with `Prisma.raw` and its type is the union of the three legal spellings (`"PassportOrder"."orgId"`, `"p"."orgId"`, `"po"."orgId"`). Callers cannot inject an arbitrary identifier. It once emitted bare `"orgId"` with callers appending qualifiers, which produced `... ) ON "PassportOrder"."orgId"` in three of four queries. Those threw on every call.

`OrderBatch` has no `orgId`. A batch spans whatever orders were put in it, so one batch can hold two orgs. Tools scope on the joined orders:

| Function | Scopes on | Consequence |
| --- | --- | --- |
| `listPassportBatches` | `po."orgId"` through a LEFT JOIN | A mixed batch lists for both orgs. `orderCount` counts only the caller's orders. Two admins see different counts. |
| `passportOrdersInBatch` | `p."orgId"` | A scoped admin on a mixed batch changes only their own orders. Safe direction. |
| `deletePassportBatch` | negates the same predicate | A scoped admin cannot delete a mixed batch, since releasing it would release the other org's orders. |
| `createPassportBatch` | `PassportOrder."orgId"` | A scoped admin cannot form a mixed batch or pull an order out of one. |

Nobody outside an org can see, move or delete an order. The only oddity is cosmetic: a viewer-relative `orderCount`. The alternative is an `orgId` plus foreign key on `OrderBatch`, which makes mixed batches impossible at the schema level. Cost is a migration plus a rule that superadmins can no longer batch across orgs. Open question whether that trade is worth it.
