# Operations

Scripts, workflows, config and the database schema. Everything here is
something an operator runs, or something that runs on a schedule without an
operator watching.

## Scripts

Every script is `bun scripts/<name>`, or a `package.json` shortcut where one
exists. Read the safe/destructive column before running anything against a
database you care about.

| Script | What it does | Safe against production | Destructive |
| --- | --- | --- | --- |
| `run-retention.ts` | Retention purge. Dry run by default. | Yes, dry run only | With `--apply`: permanent delete |
| `backfill-user-pii.ts` | Rewrites plaintext identity columns into ciphertext. Dry run by default. | Yes, dry run only | With `--apply`: rewrites rows, no archive |
| `cleanup-uploads.ts` | Deletes unreferenced R2 objects, one page at a time. | Yes | With `--apply`: deletes objects |
| `migrate-hackatime-projects.ts` | One-off DDL, hand-written to match an existing migration. | No | Drops and adds columns |
| `seed-fulfillment.ts` | Fills the admin fulfilment queue with fake orders. | No | Deletes and recreates shop rows |
| `sync-airtable.ts` | Mirrors app tables into an Airtable base. | Yes | Deletes cells in Airtable |
| `sync-ari.ts` | Cron fallback that corrects dropped Ari webhook deliveries. | Yes | Writes to submissions, can mark rejected |
| `settle-approved.ts` | Settles one Ari-approved ship by hand. | Yes | Awards credits, irreversible ledger row |
| `push-unified.ts` | Pushes one accepted submission to the Unified YSWS base. | Yes | Creates an external record |
| `email-queue.ts` | Drains the email queue. | Yes | Sends email, cannot be unsent |
| `sca-gate.ts` | Reads `bun audit`, decides pass or fail. Read only. | Yes | No |
| `check-commits.mjs` | Conventional Commits gate. Read only. | Yes | No |
| `check-layout.mjs`, `check-footer.mjs` | Headless-browser layout and contrast checks against a running dev server. | Yes | No |
| `palette-lint.mjs` | Scans landing-page files for off-token colours. Read only. | Yes | No |
| `smoke-test.sh` | Curl-based health, header and auth checks against a base URL. | Yes | Sends one Mailpit email when `EMAIL_PROVIDER=mailpit` |
| `set-superadmin.ts` (repo root) | Promotes exactly one named account to SUPERADMIN. | Yes, with `--email` and `--yes` | Grants god-mode; audited |
| `prisma/seed.ts` | Development seed: org, YSWS row, two users, a test order, shop items. | No | Upserts and creates dev rows |

### Dry run by default

`run-retention.ts` and `backfill-user-pii.ts` are the two that purge or
overwrite, and both take `--apply` to actually do it. The reason is that
neither has an archive. A mistyped `RETENTION_*_MONTHS` was once able to
empty the whole audit trail in a single scheduled run, and a mistake in the
PII backfill is not recoverable from a backup you can trust to be current.

Both scripts reject unknown arguments rather than ignoring them. A typo like
`--aplly` must not read as "no --apply" and quietly do nothing on the one path
that mutates.

`cleanup-uploads.ts` is also read-only unless given `--apply`, and
`--apply` additionally requires `--writes-paused`. That second flag is the
point: the reference check races with concurrent writes, so an upload created
after the page was listed can look unreferenced. It has a defence of its own
(the delete is conditional on the ETag captured at list time, so a replacement
object is not deleted), but the flag is the human acknowledgement that
application writes, including the scheduled jobs and admin actions, are paused
for the run.

Run bounded pages on a schedule for every prefix in `UPLOAD_PREFIXES`, persist
`nextCursor` from the JSON output, and clear it only when the prefix is
exhausted. Do not set an unconditional bucket lifecycle rule. Attached images
have to survive.

### The scripts that are not dry run

`migrate-hackatime-projects.ts`, `seed-fulfillment.ts` and `prisma/seed.ts`
write on the first line. The other scripts write only in response to their
flags or to live data they are correcting.

`seed-fulfillment.ts` and `prisma/seed.ts` both refuse to run with
`NODE_ENV=production` unless `FORCE_SEED=1`. `seed-fulfillment.ts` is safe to
re-run: every row it writes is tagged with `[seed:fulfillment]` in its note,
tagged rows are cleared first, and the clear step unwinds the credits and stock
the create pass spent. `--reset` additionally drops the `tech` and `swag`
catalogue and the five seeded buyer accounts.

`set-superadmin.ts` has no implicit target. It used to promote the most
recently created user when given no arguments, which meant a bare
`bun run set-superadmin` against the wrong `DATABASE_URL` handed god-mode to an
arbitrary account. It now requires `--email <address>` and `--yes`, prints the
resolved target before writing, and refuses to run under
`NODE_ENV=production` unless `FORCE_SUPERADMIN=1`.

It writes an audit row either way. `lib/audit.ts` resolves request context
(ip, user-agent, request id) through `next/headers`, which has no request scope
in a CLI process and throws, so the script tries the shared helper first and
falls back to writing the `AuditLog` row directly. The fallback omits the raw
email so it keeps the PII redaction `auditLog()` would otherwise apply. A
promotion made outside the app has to be as traceable as one made inside it.

## Secret hygiene

These rules are not stylistic. Each one exists because the alternative has
already caused a problem or is a known way to cause one.

**Secrets are scoped to the step that needs them, never the job.** In
`ari-sync.yml`, `email-queue.yml` and `retention.yml`, `DATABASE_URL` and the
provider credentials are declared in the `env:` block of the one step that
opens a database connection or calls an API. They are not job-level. A job-level
`env:` puts the secret in the environment of checkout, `bun install`, and
`bunx prisma generate` as well, which means a compromised or mistyped step
anywhere above has it. Keep the secrets at the bottom of the file where the
thing that talks to the world is.

**`bun install` always runs with `--ignore-scripts`.** A dependency lifecycle
script is arbitrary code execution on the runner, and `bun install` running
there is code this job does not control. Nothing in the tree needs one:
`prisma generate` has its own explicit step, `@prisma/engines` ship vendored,
and `@sentry/cli`'s postinstall only fetches a binary used for source-map
upload at release. The Dockerfile installs the same way. Keep `--ignore-scripts`.

**`prisma generate` gets a throwaway DATABASE_URL, never the real one.**
`generate` only parses the schema and never opens a connection, so it does not
need a working URL. Handing it the production one puts that secret in the
environment of a step that has no use for it.

**Feature flags gate the cron, not the schedule.** `ari-sync.yml` and
`email-queue.yml` keep their `schedule:` entry and gate the job with
`if: ${{ vars.FEATURE_ARI == 'true' }}`. This has happened before: commit
8de683b disabled the Ari schedule by commenting out `schedule:`, and commit
da695dc, a landing-page commit, put it back with no reference to it. A cron
cannot be recovered from a git log, a config flag can.

**Actions are pinned to a full 40-character commit SHA.** `refs/tags/*` are
mutable, so a floating `@v4` can change the code that runs in CI with no diff
in this repo. The trailing comment on each `uses:` line records the
human-readable version for humans and for dependabot.

**Every workflow declares least-privilege `GITHUB_TOKEN` permissions.**
`contents: read` at workflow level, with the one job that needs more
(`gitleaks`, which reads PR metadata) overriding it at job level.

### Retention is floored, batched and dry run

The retention sweep is the only unattended job that deletes. Three properties
keep a bad run from being a bad week.

The window is floored at one month (`RETENTION_MIN_MONTHS`). The cutoff is
computed with `Date#setMonth`, which truncates its argument, so any value under
1 collapses to the current month. `RETENTION_AUDIT_MONTHS=0.000001`, or a stray
`0` left by a bad deploy, puts the cutoff at "now" and deletes every audit row
and every email delivery, irreversibly. An out-of-range window throws rather
than being clamped to the default, because a silently clamped value would purge
with a window nobody asked for.

Deletes are batched at `RETENTION_PURGE_BATCH` (1000 rows) per statement and
loop until a batch comes up short. No single statement can remove an unbounded
number of rows, so the blast radius of one statement and the transaction it
holds stays bounded even when the entire table is eligible.

The recipient PII scrub is one statement, not a loop, and it is capped at 1000
orders with `FOR UPDATE OF o SKIP LOCKED`. Parents are locked before children so
a reopened order cannot slip between the read and the update, and a concurrent
sweep skips the locked rows instead of double-scrubbing. `updatedAt` is
deliberately preserved: anonymisation is not order activity, and bumping it
would postpone the next sweep of late-arriving child PII.

Note that the scrub is a control, not a delete. Dropping the weekly job would
quietly stop the recipient-PII scrub, which is why the workflow stays wired up
even though `bun run retention` alone is safe.

### sync-ari exits non-zero on failure

`sync-ari.ts` is the fallback for webhook deliveries that never arrived, which
makes a green run that fixed nothing the exact failure it exists to catch. So it
counts `resendFailures` and `checkFailures` separately from the informational
counts, and sets `process.exitCode = 1` when either is non-zero.

It also fails fast on a half-configured Ari. `isAriEnabled()` collapses "the
flag is off" and "the flag is on but the credentials are missing" into a single
false, and the old code exited 0 on both. A missing `ARI_PROGRAM_ID` made the
hourly job report green while correcting nothing. It names the missing
variables and never prints a secret value.

The rejection path re-checks under the user lock. The batch of open ships was
read unlocked, so a webhook can approve and award in between; an unconditional
write of REJECTED would land on an already-credited submission with no reversal
path. When the lock finds it settled, the script says so and moves on.

## Commit message convention

`scripts/check-commits.mjs` enforces three rules:

1. `type(scope): description`, with the scope optional. `feat: ...`,
   `fix(parser): ...`, and `type!: ...` for a breaking change.
2. A description immediately after the prefix, at least 10 characters.
3. `BREAKING CHANGE:` in uppercase. A lowercase `breaking change:` anywhere in
   the body fails.

The known types are `feat`, `fix`, `chore`, `docs`, `style`, `refactor`,
`perf`, `test`, `build`, `ci`, `revert`, `improvement`, `breaking`. A type
outside that list is reported but does not fail the build on its own; the spec
explicitly allows other types. `breaking` is not in the spec but is in the
list, because the repo already uses `BREAKING(scope):` (8bb8f99, ef559c7) and
a gate that fails on the project's own established convention gets switched off
within a week.

Deliberately not enforced, because every existing commit would fail it:
description length beyond the floor, imperative mood, trailing full stop, the
presence of a body, and ticket references in the footer.

With no argument the script checks every commit reachable from HEAD that is not
on the default branch's remote-tracking ref, resolving the base from
`origin/main`, `origin/master`, or `refs/remotes/origin/HEAD`. If there is no
upstream at all it falls back to the last 50 commits rather than silently
passing. In CI, pass the merge base.

## next.config.ts

`output: "standalone"` and `poweredByHeader: false`.

### Headers

Six baseline headers go out on `/:path*`:

| Header | Value |
| --- | --- |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `same-origin` |
| `Content-Security-Policy` | `frame-ancestors 'none'` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |

Caddy still fronts the app and can add more. These ship however the app is
reached. The baseline CSP is only `frame-ancestors` on purpose: a full
`script-src` would break Next's inline runtime without nonces.

The real CSP is built per request in `proxy.ts` with a nonce and is both
enforced and reported. The baseline in `next.config.ts` is a strict subset.
Browsers intersect multiple policies rather than replacing them, and both
policies agree on `frame-ancestors 'none'`, so the effective result is the
per-request one. Before it was enforced, the nonce policy was generated,
forwarded to the renderer and then discarded, which left reflected and stored
XSS free to execute.

### Image and remote patterns

`images.remotePatterns` allows four fixed https hosts (`*.hackclub.com`,
`*.hackclub-assets.com`, `avatars.githubusercontent.com`,
`lh3.googleusercontent.com`), plus:

- The origin derived from `imagePublicBase()` via `R2_PUBLIC_URL`. This is the
  same source of truth the CSP's `img-src` uses, so the two cannot drift.
  Host-only, no credentials, and the hostname is charset-checked. Anything else
  is dropped rather than guessed at. There is no wildcard here and the host is
  never taken from user input. If `R2_PUBLIC_URL` is unset, `imagePublicBase()`
  falls back to `AUTH_URL`, the app's own origin, which `next/image` already
  serves without a pattern and which `img-src 'self'` already covers, so
  nothing is added.
- Plain `http` is accepted only for loopback. A real bucket origin is https.
  This exists so a local run works: `R2_PUBLIC_URL` legitimately points at
  `http://localhost:3000/api/images` when there is no bucket, and
  `next/image` refuses an unlisted host either way. Loopback cannot be an
  exfiltration target.
- Loopback entries for `localhost`, `127.0.0.1` and `[::1]`, with no `port`. An
  omitted port matches any, which is what lets one entry serve `localhost:3000`
  and `localhost:3001` without a rebuild.

Both loopback additions are gated on `isLoopbackDeployment()`, which is derived
from `R2_PUBLIC_URL` and `AUTH_URL` rather than `NODE_ENV`. Keying off
`NODE_ENV` was a real bug: `bun run build && bun start` on a laptop is a
production build pointed at localhost, so gating on `NODE_ENV` dropped the
loopback patterns exactly there and broke `/me/shop` images with
`"url" parameter is not allowed` while `next dev` worked fine.

The same gate controls `dangerouslyAllowLocalIP`. Next refuses any upstream
image whose hostname resolves to a private IP, as an SSRF guard, and
`/api/images` is this app's own route, so on a local run the optimiser would be
fetching from itself and the guard would fire. A real deployment leaves the
flag false and keeps the guard fully intact. There is no exposure even when it
is true: the host is fixed by config, not by request input, and it can only
ever be the loopback interface.

`serverActions.bodySizeLimit` is `6mb`. Next's default is 1MB, and the
recipient passport photo is posted as a Server Action and validated against
`MAX_FILE_SIZE` (5MB) in `app/actions/recipient.ts`, with the UI advertising
"up to 5MB". At the default every photo between 1MB and 5MB was rejected by
the platform before the action's own validation ran. The headroom covers the
multipart form-data envelope around the file itself.

`withSentryConfig` uploads source maps only when `SENTRY_ORG`,
`SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN` are set at build time.

## The Prisma schema

Enums: `Role`, `OrderStatus`, `OrderTransition`, `EventType`, `ActorType`,
`SubmissionStatus`, `OrgRole`, `CreditTransactionType`, `ShopOrderStatus`.

Models, grouped by what they are for:

| Model | Holds |
| --- | --- |
| `User` | Account, roles, credit balance, HCA identity and address claims |
| `Account`, `Session`, `VerificationToken` | Auth.js tables |
| `Org`, `OrgMember`, `YSWS`, `OrganizerYSWSMembership` | Tenancy. An org owns one or more YSWS programmes |
| `PassportOrder`, `PassportRecipient`, `PassportVersion`, `Shipment`, `OrderEvent` | Passport fulfilment, including the recipient magic-link token |
| `AuditLog`, `EmailDelivery` | Audit trail and the email log that retention purges |
| `Submission`, `Vote`, `Project`, `ProjectHackatimeClaim`, `JournalEntry` | The maker side: projects, journal entries, submissions, and the Hackatime-time accounting |
| `CreditTransaction`, `ShopItem`, `ShopOrder`, `OrderBatch`, `OrderBatchPassport` | Shop, credits and post-office batches |
| `RaffleDraw` | Frozen draw snapshots, so a rename cannot rewrite history |
| `AriWebhookDelivery` | Webhook idempotency keys |
| `WaitlistSignup` | Waitlist emails |

### The schema/migration hazard

**A table that a migration creates but `schema.prisma` does not declare will be
dropped by the next `migrate dev`.** This is not hypothetical. It happened.

`OrderBatch` and `OrderBatchPassport` were created by migrations
`20261004180830_shop_order_batches` and `20261004190000_order_batch_passport`,
then dropped from `schema.prisma`, while `lib/order-batches.ts` kept querying
both through raw SQL. Prisma believed the tables did not exist, so the next
`migrate dev` emitted `DROP TABLE "OrderBatch"` and
`DROP TABLE "OrderBatchPassport"` and destroyed every batch, including the
passport batches the fulfilment run depends on.

The gap was invisible. The raw SQL kept working against tables that were still
really there, so nothing errored until the drop landed.

Both tables are declared in `schema.prisma` now, with `@@map` to their existing
names, so Prisma owns them again. `Project.flaggedAt` carries the same history:
`@@index([flaggedAt])` was created by
`20261002020000_project_flag_and_double_dip` and would have been dropped for
the same reason until it was declared.

The rule this gives you: **if code queries a table, the table is in
`schema.prisma`.** Raw SQL against an undeclared table is what makes this
failure possible in the first place, because it keeps working right up until
the moment it does not. When a migration creates a table, add the model in the
same commit. `bunx prisma migrate diff --from-migrations prisma/migrations
--to-schema prisma/schema.prisma` will show you the disagreement before it
becomes a drop.

`OrderBatchPassport.orderId` deliberately has no foreign key to
`PassportOrder`, matching what the migration actually built. Adding one now
would mean a `PassportOrder` delete could start failing on a constraint no code
expects, and batch membership is disposable.

## Tests

Two layouts, and the split is deliberate.

Colocated `*.test.ts` next to the source is the default. It lives in `lib/` and
alongside components. A unit test for a module belongs next to that module.

`tests/` holds anything that needs to stand on its own. That means three
kinds of thing:

- Security regression suites that mock module boundaries, which have to run in
  their own process (see the Bun gotcha below). `tests/defensive-security.test.ts`,
  `tests/org-order-security.test.ts`, `tests/passport-batch-scope.test.ts`,
  `tests/waitlist-security.test.ts`, `tests/ysws-context-security.test.ts`.
- Repo-wide invariants that are about the codebase rather than one module.
  `tests/api-auth-coverage.test.ts` walks every `app/api/**/route.ts` and fails
  if one has no auth marker and is not in `KNOWN_PUBLIC`, because `proxy.ts`
  only redirects pages and does not 401 unknown API routes, so a new route that
  forgets auth would be silently public. `tests/auth-provider-invariant.test.ts`
  asserts the single-provider invariant that keeps
  `allowDangerousEmailAccountLinking` safe.
- Manual and integration harnesses that are not part of the default `bun test`
  run. `tests/e2e-ari-r2.ts` drives the real Ari and R2 SDKs against a
  throwaway database on port 5567 and must never be pointed at app data.
  `tests/security-database.integration.ts` and
  `tests/security-redis.integration.ts` are opt-in and refuse to run without
  their explicit acknowledgement env vars.

### mock.module is process-global

Bun's `mock.module` replaces a module for the whole process, not for the file
that calls it. Mocks set up by one suite are visible to every other suite that
loads the same dependency, in whatever order Bun happens to run them.

That is why the security suites above each `Bun.spawn` their fixture in a
child process and assert on its exit code and stdout. Running one of those
fixtures in-process, or adding a suite that mocks the same modules alongside
them, produces failures that have nothing to do with the code under test.

**A bare `bun test` manufactures phantom failures for this reason.** Do not
trust one. Run the mocked suites the way CI does, which is per-file with
explicit isolation. CI runs three files individually first
(`lib/ari-submission.test.ts`, `lib/submission-accounting.test.ts`,
`lib/journal-time.test.ts`) and then one invocation excluding those three with
`--path-ignore-patterns`. `--isolate` is not an option: it segfaults the pinned
Bun on `TicketDialog.test.tsx`.

The timeout is a CLI flag, `--timeout 20000`, never a `bunfig.toml` key. Bun
1.4.2 ignores `[test] timeout`, and a config file that silently does nothing is
worse than none. The value is 20s because `lib/submission-accounting.test.ts`'s
first test was measured at 4.03s against a default of 5s, every other test in
that file running under 0.35s, and it failed about one run in four purely on
its own module-graph warm-up. A real hang still fails at 20s because a deadlock
never resolves.

## Migrations

The `migration.sql` files still carry comments. That is on purpose and they
should stay: Prisma stores a checksum of each migration file in
`_prisma_migrations`, and editing a file after it has been applied makes a later
`migrate deploy` fail on the checksum mismatch. Note them, do not rewrite them.

There are no `DROP TABLE` statements in the migrations directory. If one
appears in a generated migration, that is the hazard above firing.