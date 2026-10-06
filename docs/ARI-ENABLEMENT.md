# Enabling Ari in production

Ari is the review service. Embassy sends it a "ship" when a maker submits, and
Ari sends review decisions back to `POST /api/webhooks/ari`. Only the webhook
awards credits (`app/api/webhooks/ari/route.ts:98`, `docs/ARI-AND-PUSH.md:265`).

This file is the order of operations for turning it on in production. It assumes
you have not read any code.

State as of this writing:

- `FEATURE_ARI` is not set on the production deployment at all, so it is off
  (`lib/env.ts:137` defaults it to the string `"false"`, and `lib/ari.ts:12`
  treats anything that is not `"true"` as off).
- `ARI_PROGRAM_ID`, `ARI_SIGNING_SECRET` and `ARI_WEBHOOK_SECRET` are not set.
- No `R2_*` variable is set either, which matters more than it looks. See
  "R2 is off in production today" below.

---

## 1. The rule: every variable first, the flag last

`lib/env.ts` fails fast. `instrumentation.ts:4` calls `assertEnv()`, and
`assertEnv` throws when validation fails and `NODE_ENV=production`
(`lib/env.ts:314-322`). Next 16 refuses to serve a request when the
instrumentation hook throws, so a single failed check takes down every route on
the site. This is not theoretical: it is what the 2026-10-05 outage was
(`docs/PROD-STATUS.md:15-19`, `docs/TOOLING.md:392-397`).

Setting `FEATURE_ARI=true` immediately activates nine extra checks in
`validateEnv` (`lib/env.ts:229-246`): seven variable presence checks and two on
the public image base. If any one of them fails, the pod boots, logs the issue
and then serves 500 on everything.

So: add the variables, in one deploy, with the flag still off. Confirm the site
is healthy. Only then add `FEATURE_ARI=true` in a second deploy.

### What you will observe if you get the order wrong

- Every route, including `/`, `/me` and `/api/health`, returns 500.
- The log line, once per failed check, from `lib/env.ts:320`:

  ```
  [env] FEATURE_ARI=true but R2_BUCKET is missing (R2 hosts thumbnails).
  ```

  then the thrown message from `lib/env.ts:310-312`:

  ```
  Invalid environment: FEATURE_ARI=true but R2_BUCKET is missing (R2 hosts thumbnails). | FEATURE_ARI=true but no public image base: set R2_PUBLIC_URL or AUTH_URL.
  ```

  Issues are joined with `" | "` on one line. If an error tracker groups these,
  the title is the whole first line, so search for `Invalid environment:` and
  read the whole message.
- The pod is still healthy. Uptime is unbroken. The deployment has no HTTP
  health check configured at all (`healthCheckEnabled: false` on the `main`
  deployment, read from the Orchard dashboard), so there is nothing that would
  go red. A green pod proves the process started, not that it serves.
- Recovery is one variable change: set `FEATURE_ARI=false`, or delete the
  variable that is missing. The site comes back on the next deploy.

---

## 2. Every variable required, and where it comes from

`validateEnv` with `FEATURE_ARI=true` performs these cross-checks, all of them
fatal in production (`lib/env.ts:229-246`):

1. `ARI_PROGRAM_ID`, `ARI_SIGNING_SECRET` and `ARI_WEBHOOK_SECRET` are all
   non-empty (`lib/env.ts:230-232`).
2. `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET`
   are all non-empty (`lib/env.ts:233-235`).
3. A public image base exists, that is `imagePublicBase()` returns something
   (`lib/env.ts:236-238`).
4. That base is not loopback (`lib/env.ts:239-245`). The wording differs by
   `NODE_ENV` but both are issues and both fail.

Notes on the individual variables:

| Variable | What it is | Where to get it | Validation |
| --- | --- | --- | --- |
| `ARI_PROGRAM_ID` | Identifies this YSWS programme to Ari. | Ari's programme settings. `node_modules/@hackclub/ari/README.md:23` says "Your program ID from Ari". Ari's own documentation is behind a sign-in wall (`OPEN_QUESTIONS.md:118-123`), so the exact URL is not in the repo. | Presence only, no format check (`lib/env.ts:139`). A typo passes validation and fails at the first API call. |
| `ARI_SIGNING_SECRET` | Signs outbound requests from Embassy to Ari. | Ari programme settings, same place as the program id. `node_modules/@hackclub/ari/README.md:29`. | Non-empty and not placeholder-looking (`lib/env.ts:140`, `45-59`). No length floor. |
| `ARI_WEBHOOK_SECRET` | Verifies inbound decisions from Ari. Different secret from the signing one (`node_modules/@hackclub/ari/README.md:85`). | Ari programme settings. | Same as above (`lib/env.ts:141`). |
| `R2_ACCOUNT_ID` | Cloudflare R2 account the image bucket lives in. | Cloudflare. The values are not in the repo. `.env.example:89-92` lists the four R2 names with no values. | Presence only (`lib/env.ts:143`). |
| `R2_ACCESS_KEY_ID` | R2 API token access key id. | Cloudflare. | Presence only (`lib/env.ts:144`). |
| `R2_SECRET_ACCESS_KEY` | R2 API token secret. | Cloudflare. | Non-empty, not placeholder (`lib/env.ts:145`). |
| `R2_BUCKET` | Bucket that holds thumbnails, journals and shop images. | Cloudflare. | Presence only (`lib/env.ts:146`). |
| `R2_PUBLIC_URL` | Optional. Override for where images are publicly readable. | Leave it unset. See the next section. | If set, it must parse as a URL (`lib/env.ts:147-150`). |
| `FEATURE_ARI` | The flag itself. Set to the string `true`. | Last. | Any casing, whitespace tolerated (`lib/env.ts:182`). |

Two things about the credential checks that will bite you if you assume
otherwise:

- `ARI_SIGNING_SECRET`, `ARI_WEBHOOK_SECRET` and `R2_SECRET_ACCESS_KEY` go
  through `externalCredential` (`lib/env.ts:45-59`), which checks non-empty and
  rejects values beginning with `generate`, `placeholder`, `changeme`, `secret`,
  `your`, `example`, `dummy`, `replace` and similar (`lib/env.ts:5-6`). It does
  not check length. A one-character secret passes validation. Verified by
  running `validateEnv` with `ARI_SIGNING_SECRET=a`.
- That placeholder rule also means a preflight run with values like
  `REPLACE_ME` fails on the placeholder check, not on anything real. Do not read
  that as "the value is wrong shape". Put real-length values in the preflight
  file and keep the real values out of your shell history and your clipboard.

### R2 is off in production today

None of the `R2_*` variables is set on the production deployment. Two
consequences, both read from the code rather than inferred:

- `getR2Config()` returns null (`lib/r2.ts:19-29`), so `isR2Enabled()` is false
  and `POST /api/uploads` answers `503 Image uploads are not configured.`
  (`app/api/uploads/route.ts:11`, `lib/image-upload-handler.ts:36`). The
  thumbnail picker on the project form posts there
  (`app/(site)/me/ProjectForm.tsx:312-325`), so today no maker can attach a
  thumbnail at all.
- With `FEATURE_ARI` on in production, a submission without a thumbnail is
  refused (`app/actions/submissions.ts:76` and `:154`), and so is the send
  itself (`lib/ari.ts:173-176`). So the R2 variables are not paperwork. Without
  them the moment you flip the flag, every maker is blocked at submit time with
  `Add a thumbnail image before submitting.`

Adding the four R2 variables turns image uploads on as a side effect. That is
the intended state, but it is a change makers will notice.

### AUTH_URL versus R2_PUBLIC_URL

`imagePublicBase()` (`lib/r2-public-url.ts:1-8`):

- If `R2_PUBLIC_URL` is set and non-empty, that is the base, with trailing
  slashes stripped.
- Otherwise, if `AUTH_URL` is set and non-empty, the base is `AUTH_URL` plus
  `/api/images`.
- If both are empty, the base is null and check 3 above fails.

So you do not need `R2_PUBLIC_URL`. Production already has
`AUTH_URL=https://embassy.hackclub.com`, which derives
`https://embassy.hackclub.com/api/images`. Verified by running
`imagePublicBase()` against production's `AUTH_URL`. The bucket has no public
r2.dev domain; the app streams images itself from `/api/images`
(`app/api/images/[prefix]/[userId]/[file]/route.ts`, `.env.example:93-98`).

Ari fetches thumbnails server-side during review, so the base has to be
reachable from the internet. `https://embassy.hackclub.com/api/images` is. A
loopback base is a hard failure rather than a warning, in production and
outside it, so you cannot end up in the quiet state where the site boots and
every reviewed project has no image.

`R2_PUBLIC_URL` also feeds the Content-Security-Policy `img-src` and the
Next.js `remotePatterns` allowlist (`proxy.ts:44-46`, `next.config.ts:26`,
`lib/security-headers.ts:25`). Set it only if you are moving images off this
app's own host, and rebuild if you do, because `next.config.ts` reads it at
build time.

---

## 3. Verifying before you flip the flag

### Is there a dry run?

Partly. There is no Ari dry run: nothing in the repo sends a test ship, and
`lib/ari.ts` has no dry-run mode. The first real send is a real submission or a
real retry button press.

There is, however, a way to run the exact production validation against a
candidate environment with no deploy and no database. `validateEnv()` is a pure
function over `process.env` (`lib/env.ts:164`). Write a file containing the
variables production will have, then:

```bash
cd /path/to/embassy
cat > /tmp/ari-preflight.ts <<'EOF'
const repo = process.argv[2];
const file = process.argv[3];
for (const line of (await Bun.file(file).text()).split("\n")) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const eq = t.indexOf("=");
  if (eq === -1) continue;
  let value = t.slice(eq + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  if (value !== "") process.env[t.slice(0, eq).trim()] = value;
}
const { validateEnv } = await import(`${repo}/lib/env.ts`);
const { isAriEnabled, getAriClient } = await import(`${repo}/lib/ari.ts`);
const { imagePublicBase, resolvePublicImageUrl } = await import(`${repo}/lib/r2-public-url.ts`);
const { ok, issues } = validateEnv();
console.log(`validateEnv ok: ${ok}`);
for (const issue of issues) console.log(`  issue: ${issue}`);
console.log(`imagePublicBase: ${imagePublicBase() ?? "(null)"}`);
console.log(`isAriEnabled: ${isAriEnabled()}`);
console.log(`Ari client: ${getAriClient() ? "constructs" : "null (refuses every send)"}`);
console.log(`thumbnail rewrite: ${resolvePublicImageUrl("http://localhost:3000/api/images/thumbnails/u1/" + "a".repeat(32) + ".webp")}`);
const pass = ok && isAriEnabled();
console.log(pass ? "VERDICT: safe to set FEATURE_ARI=true" : "VERDICT: do not enable yet");
process.exit(pass ? 0 : 1);
EOF
bun --no-env-file /tmp/ari-preflight.ts "$PWD" /tmp/candidate.env
```

Put every variable production currently has in `/tmp/candidate.env`, plus the
four R2 ones and the three Ari ones, plus `FEATURE_ARI=true`. It must be the
complete set, because `validateEnv` checks everything, not just the Ari block.
The script prints no values, only names and verdicts. `--no-env-file` matters:
Bun loads the repository `.env` automatically, which would quietly contribute
values and make a broken candidate look fine.

This was run against a full candidate built from production's current values
plus the seven new ones and it printed `validateEnv ok: true`,
`imagePublicBase: https://embassy.hackclub.com/api/images`, `isAriEnabled:
true`, `VERDICT: safe to set FEATURE_ARI=true`. Deleting one R2 variable from
the same file produced the exact issue string production will log. The
repository's own tests cover the same rules: `bun test lib/env.test.ts`
(37 tests, all passing as of this writing).

### What the preflight cannot tell you

It cannot tell you whether `ARI_PROGRAM_ID` is the right programme, whether the
signing secret is the current one, or whether the webhook secret matches what
Ari has on file. Those are wrong-value problems and validation has no opinion
about them. The first observable sign is a failed send with `ariSendError` set
(`lib/ari.ts:158-164`).

### Is there a health or diagnostic endpoint?

- `GET /api/health` (`app/api/health/route.ts:4-17`) runs `SELECT 1` and returns
  `{"status":"healthy"}`. It knows nothing about Ari, and it is one of the routes
  that returns 500 during a validation failure, because the failure happens
  before routing.
- No platform-level health check is configured on the production deployment, so
  there is nothing outside the app that would notice.
- `POST /api/webhooks/ari` is the one endpoint that reports the flag's state, as
  a side effect. `app/api/webhooks/ari/route.ts:274-275` returns 503 with the
  body `Ari webhooks are not configured.` when `isAriEnabled()` is false. That
  is what production answers today. Once the flag is on, the same unsigned POST
  should fall through to signature verification and answer `400` with
  `{"error":"Invalid webhook."}`
  (`node_modules/@hackclub/ari/dist/webhooks.js:134`). Inference from the SDK
  source: it cannot be checked without enabling. It is safe to run, it is
  rate-limited at 120 a minute (`lib/rate-limit.ts:172`), and it needs no
  secret.

```
curl -s -o /dev/null -w "%{http_code}\n" -X POST \
  https://embassy.hackclub.com/api/webhooks/ari \
  -H 'content-type: application/json' -d '{}'
```

503 means off. 400 means on.

### The Ari CLI

`scripts/sync-ari.ts`, run as `bun run ari:sync` (`package.json:15`), is the only
Ari script in the repo. It is not a dry run and not a validator. It refuses to
start if the flag is off, or if the flag is on and a credential is missing
(`scripts/sync-ari.ts:7-26`). It does not call `validateEnv`, so it cannot take
the site down. See the next section for what it does select.

### Log lines that mean the deploy worked

Deployment logs are read with the Orchard MCP, `get_deployment_logs` on the
`main` deployment (`docs/TOOLING.md:337-348`). Success looks like:

- No line matching `Invalid environment:` and no line matching `[env] `
  (`lib/env.ts:320`).
- Startup reaching `Ready` the way it does today, with no throw between the
  Prisma migrate output and `Ready`.

Log lines that mean it failed:

- `[env] ` followed by the issue text, once per issue.
- `Invalid environment:` followed by the same issues joined with `" | "`.

Log lines for a successful send, from `scripts/sync-ari.ts`:

```
ari sync: resent <submissionId> as <ariSubmissionId>
ari sync: <n> of these had never been sent at all, because Ari was off when they were submitted
ari sync: resent <resent>/<unsent>, checked <open>, updated <updated>, marked rejected <decided>, reopened <healed>, failed <failures>
```

Failure lines from the same script:

```
ari sync: FEATURE_ARI is on but <names> not configured. ... so failing instead of reporting green.
ari sync: <submissionId> still unsent: <reason>
ari sync: <failures> item(s) failed this run; exiting non-zero.
```

The last one is `process.exitCode = 1` (`scripts/sync-ari.ts:215-219`), which is
the only way the job reports red for a partial failure.

From the app itself, a submission that was saved but not forwarded logs a
warning carrying the submission id, the project id and the reason:

```
submission saved but not forwarded to Ari
```

(`app/actions/submissions.ts:198-201`). A successful send from the app logs
nothing. That asymmetry matters: silence after a submit is what success looks
like, so check the database column, not the log.

---

## 4. What happens to submissions created while Ari was off

This is the part to read twice.

Nothing in the app goes looking for them. The submit action only calls
`sendSubmissionToAri` when `isAriEnabled()` is true
(`app/actions/submissions.ts:68`, `:176`, `:192`), and the maker's retry button
only appears when `Submission.ariSendError` is set
(`app/(site)/me/noticeModel.ts:94-102`). A submission created while the flag was
off has `ariSendError` null, because no send was ever attempted. So there is no
maker-facing notice, no retry button, and no row in the admin attention panel,
because that finding counts rows with a non-blank `ariSendError` only
(`lib/services/admin-attention-panel.ts:236-254`).

The only automatic rescue is `scripts/sync-ari.ts`. Its first query is, verbatim
(`scripts/sync-ari.ts:31-40`):

```ts
const unsent = await prisma.submission.findMany({
  where: {
    status: "SUBMITTED",
    ariSubmissionId: null,
    project: { flaggedAt: null },
  },
  select: { id: true, ariSendError: true },
  orderBy: { createdAt: "asc" },
  take: BATCH,   // BATCH is 100, scripts/sync-ari.ts:29
});
```

So it selects a row when all of these hold:

- `status` is `SUBMITTED`.
- `ariSubmissionId` is null, that is it has never reached Ari.
- The related `Project` row exists and `flaggedAt` is null. The project relation
  is optional (`prisma/schema.prisma:434`, `:471`), and a relation filter of
  this shape does not match a row whose project is null. I am inferring that
  from the schema and Prisma's relation semantics; I have not read the
  generated SQL.
- It is in the oldest 100 such rows. More than 100 and the rest wait for the
  next run.

The submission sitting in production right now was created while the flag was
off, so `ariSubmissionId` is null and `ariSendError` is null. On those grounds
it is selected. It is still not guaranteed to send, because
`sendSubmissionToAri` applies its own refusals after the query
(`lib/ari.ts:116-180`):

- Project flagged: held, no send. The query already excludes these.
- Status not `SUBMITTED`, or credits already awarded (`lib/ari.ts:130-132`).
- Maker has no email or no Slack id (`lib/ari.ts:167-169`).
- Project has no code URL or no demo URL (`lib/ari.ts:170-172`).
- No resolvable thumbnail, and in production that is a refusal
  (`lib/ari.ts:173-176`). This is the one to expect. Description, code URL, demo
  URL and the Hackatime project links were required at submit whether or not the
  flag was on (`app/actions/submissions.ts:71-77`), and so were the maker's
  email and Slack id, which the transaction re-check demands unconditionally
  (`app/actions/submissions.ts:153-157`). The thumbnail is the only requirement
  that was conditional on the flag (`app/actions/submissions.ts:76`, `:154`), and
  today a maker cannot upload one at all because R2 is not configured.
- No verified Hackatime source: uid, at least one project name, and a start
  date (`lib/ari.ts:178-180`).

Each refusal writes the reason into `Submission.ariSendError`
(`lib/ari.ts:158-164`), which is what makes the maker's retry button appear and
what puts it in the admin attention panel. So a failed rescue becomes visible;
a never-attempted one is invisible until the script runs.

Three ways to get the pending submission sent, in order of preference:

1. Set the repository Actions variable `FEATURE_ARI` to `true` and add the three
   Ari credentials as repository secrets. The workflow runs hourly at minute 17
   and is gated on `if: ${{ vars.FEATURE_ARI == 'true' }}`
   (`.github/workflows/ari-sync.yml:6`, `:22`), and it reads the three secrets
   at `.github/workflows/ari-sync.yml:54-56`. Those are GitHub settings; I
   cannot read them from the repo or from the Orchard dashboard. This is a
   separate switch from the deployment env var: turning Ari on in Orchard does
   not start this job.
2. Press `Retry Ari forward` on the project, in `/admin/projects/<projectId>`,
   under Forwarding (`app/(admin)/admin/projects/[id]/ProjectDetailForms.tsx:241`,
   `:266`). It calls the same `sendSubmissionToAri` and writes an audit row
   `SUBMISSION_ARI_SEND_RETRIED` (`app/actions/admin-projects.ts:188-237`). The
   button is rendered whenever the project has a submission, regardless of
   `ariSendError`.
3. Run the script by hand against the production database from a shell that has
   `DATABASE_URL`, `FEATURE_ARI=true` and the three Ari credentials. It writes
   to submissions and can mark a project rejected (`docs/OPS.md:21`).

Before any of the three, check what the submission is missing. The admin project
page shows `Thumbnail` as either a picture or `Not set`
(`app/(admin)/admin/projects/[id]/page.tsx:157-168`), and `/admin/projects` shows
`Not forwarded` for a row with a null `ariSubmissionId`
(`app/(admin)/admin/projects/AdminProjectsClient.tsx:188-190`). If the project
has no thumbnail, fix that first, by having the maker upload one, otherwise all
three paths will fail with the same message.

---

## 5. Rollback

Turning it off is one variable: `FEATURE_ARI=false`, or delete it. That is safe
on its own. With the flag off, `validateEnv` skips the whole Ari block
(`lib/env.ts:229`), so the R2 and Ari variables can stay in place.

What stops working when you turn it off, in both directions:

- Outbound. New submissions are not forwarded. The maker sees the other copy,
  `Submitted. Your project is now in the gallery.`
  (`app/actions/submissions.ts:212-216`). `retryAriSendAction` on the maker's
  side answers `Ari review is not enabled.` (`app/actions/submissions.ts:225`).
  The admin retry calls `sendSubmissionToAri`, which returns
  `Ari is not configured.` (`lib/ari.ts:78-79`).
- Inbound, and this is the trap. The webhook handler is gated on the same
  `isAriEnabled()` (`app/api/webhooks/ari/route.ts:274-275`), so with the flag
  off every decision from Ari gets 503 and is dropped. The flag that controls
  sending is the same flag that controls receiving. Turning Ari off to stop
  sending also stops approvals from landing, and approvals are the only thing
  that awards credits.

Consequences for work that is already with Ari:

- Nothing is withdrawn. Ships stay in Ari and keep being reviewed.
  `withdrawSubmissionFromAri` returns immediately when there is no client
  (`lib/ari.ts:285-286`), so flagging a project after a rollback withdraws
  nothing.
- Decisions that arrive during the rollback are lost to us, not to Ari. The SDK
  documents that Ari retries when it does not get a success response
  (`node_modules/@hackclub/ari/docs/webhooks.md:28`, `:70`). The retry schedule
  is not in the repo, so treat re-enabling quickly as the recovery, not waiting.
- While the flag is off, `ari:sync` also stops. It exits 0 with
  `ari sync: FEATURE_ARI off, nothing to do` (`scripts/sync-ari.ts:9-13`), so
  the fallback is inert too. Note that the Actions job passes its own
  `FEATURE_ARI: "true"` in the step env (`.github/workflows/ari-sync.yml:53`), so
  the workflow keeps running as long as the repository variable is on, and the
  script runs against production regardless of the deployment's flag.
- An approval that Ari has already issued but that never reached the webhook can
  still be settled by hand: `bun run settle:approved <submissionId>`
  (`scripts/settle-approved.ts:13-33`). Read that script before using it. It
  pays `creditsForHours(submission.hackatimeHours)`, our own snapshot, not the
  reviewer's figure (`scripts/settle-approved.ts:56`), which
  `docs/ARI-AND-PUSH.md:877-884` lists as one of the ways to overpay a maker.

So a rollback is not symmetric. If the problem is that sends are failing, the
cheaper fix is usually to leave the flag on and fix the failing variable: Ari
refuses a bad ship and writes `ariSendError`, which leaves the maker whole and
visible (`app/actions/submissions.ts:193-207`). Reserve the flag-off move for
the case where you need the site to stop touching Ari at all, and accept that
review decisions stop with it.

---

## 6. Checklist after enabling

Each item is a command or something you can see. None of them is a feeling.

Before the flag deploy:

- [ ] `/tmp/candidate.env` contains production's full current variable set plus
      the four R2 names, the three Ari names and `FEATURE_ARI=true`.
- [ ] `bun --no-env-file /tmp/ari-preflight.ts "$PWD" /tmp/candidate.env` prints
      `validateEnv ok: true` and exits 0.
- [ ] The same run printed `imagePublicBase: https://embassy.hackclub.com/api/images`
      and `isAriEnabled: true`.
- [ ] `R2_PUBLIC_URL` is still unset, unless you are deliberately moving image
      hosting.
- [ ] Repository Actions variable `FEATURE_ARI` is `true` and the three Ari
      repository secrets exist, if you want the hourly rescue.

After the variables-only deploy, with the flag still off:

- [ ] `curl -s -o /dev/null -w "%{http_code}\n" https://embassy.hackclub.com/`
      returns `200`.
- [ ] `curl -s https://embassy.hackclub.com/api/health` returns
      `{"status":"healthy",...}`.
- [ ] `curl -s -o /dev/null -w "%{http_code}\n" https://embassy.hackclub.com/me`
      returns `307` to the sign-in page.
- [ ] `bun test lib/env.test.ts` passes locally: 37 tests.
- [ ] Deployment logs contain no `[env] ` line and no `Invalid environment:`.

After the flag deploy:

- [ ] `curl -s -o /dev/null -w "%{http_code}\n" -X POST https://embassy.hackclub.com/api/webhooks/ari -H 'content-type: application/json' -d '{}'`
      returns `400`, not `503`. That is the flag being on.
- [ ] The unsigned 400 body is `{"error":"Invalid webhook."}`, which proves the
      route got past the configuration gate into signature verification.
- [ ] Deployment logs again contain no `[env] ` line.
- [ ] `POST /api/uploads` no longer answers `503 Image uploads are not
      configured.` You can confirm this from a signed-in maker session; from the
      outside it answers `307` to sign-in, which proves nothing either way.
- [ ] Open `/admin/projects`. The pending submission reads `Not forwarded` until
      it is actually sent (`AdminProjectsClient.tsx:188-190`). After a successful
      send it reads `Ari · <phase>`.
- [ ] Press `Retry Ari forward` on the pending submission
      (`/admin/projects/<projectId>`, Forwarding). Success reads
      `Re-sent "<title>" to Ari. It awards no credits. That is the webhook's
      job.` (`app/actions/admin-projects.ts:235`). Failure puts the refusal
      verbatim in the red text above the button
      (`app/(admin)/admin/projects/[id]/ProjectDetailForms.tsx:254-255`); read
      it, it is the reason Ari did not take the ship.
- [ ] Confirm in the database, not in the UI, that the send happened:
      `Submission.ariSubmissionId` is non-null and `Submission.ariLastSyncAt` is
      recent. Those two columns are the only evidence that Ari received
      anything (`lib/ari.ts:250-258`).
- [ ] Check the ship in Ari itself, by the programme and by `external_id`, which
      is the `Submission.id` (`lib/ari.ts:196`). The Ari address is not in the
      repo; the only host named anywhere is the API base
      `https://webhooks.ari.hackclub.com`
      (`node_modules/@hackclub/ari/docs/api.md:22`). Expect a queued or
      processing phase.
- [ ] Only once a maker submits again: the confirmation they see reads
      `Submitted. Ari is now reviewing your project.`
      (`app/actions/submissions.ts:213-215`) rather than
      `Submitted. Your project is now in the gallery.`
- [ ] Watch the next hourly run of the Ari Sync workflow. It should log
      `ari sync: resent 0/0, checked <n>, ...` with `failed 0`, or exit non-zero
      with per-item reasons.

---

## 7. The two things that are easy to get wrong here

**A validation failure at startup looks like a total outage while every
dashboard stays green.** `assertEnv` throws in production
(`lib/env.ts:319-322`), Next 16 will not serve a request when
`instrumentation.ts` throws (`docs/TOOLING.md:394-397`), and so every route
returns 500 including `/api/health`. The pod is healthy, uptime is unbroken, and
the production deployment has no HTTP health check configured at all. Nothing
turns red. This is not a warning to be tolerated; it is the site being down. If
you set the flag before the variables, this is what you get, and the fix is one
variable change.

**A success message shown to a maker is not evidence that a downstream service
received anything.** With the flag off, submit still succeeds, still writes the
`Submission` row, and still says `Submitted. Your project is now in the gallery.`
(`app/actions/submissions.ts:212-216`). That message is chosen by the same
boolean that decides whether the send happens, so it cannot report a send that
did not occur. When the flag is on, a send that fails produces a different
maker-facing message and a warning in the log
(`app/actions/submissions.ts:198-207`), but a maker who saw the gallery copy has
no way to know their project is sitting in the database unsent, and no retry
button appears for them, because `ariSendError` was never written. The only
evidence a ship reached Ari is `Submission.ariSubmissionId` being non-null, and
the only evidence a review reached us is the webhook having written
`creditsAwarded`.
