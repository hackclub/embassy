# Embassy

Where Hack Club makers turn build logs into reviewed projects.

Embassy tracks a maker's projects, their Hackatime time, and their build
journal (with Lapse timelapse recordings attached as frozen evidence), then
submits a finished project to **Ari** for review. Ari owns the review decision;
Embassy owns the accounting around it.

## Stack

- **Next.js 16** (App Router, Turbopack) + React 19
- **Prisma 7** on PostgreSQL, **Redis** for rate limits and quota
- **Auth.js v5** with Hack Club + Hackatime + Lapse OAuth
- **Cloudflare R2** (S3-compatible) for image uploads
- **Ari** (`@hackclub/ari`) for review, **Sentry** for errors

## Getting started

```sh
bun install
cp .env.example .env      # then fill it in
bunx prisma migrate dev
bun run dev               # http://127.0.0.1:3000
```

A Nix dev shell is available (`nix develop`) with Bun, Postgres, and Redis.
`docker-compose.yml` brings up the full stack for containerised runs.

`bun run build && bun start` runs it in production mode. The build needs no
database — authed layouts are `force-dynamic`.

## The submission → review flow

This is the part worth understanding before changing anything.

1. **Submit.** A maker tears the stub off their project ticket, confirms in
   the dialog, and can leave a note for the reviewer. `submitProjectAction`
   (`app/actions/submissions.ts`) validates the project, snapshots Hackatime
   hours against an immutable source triple (uid + project + start date), and
   creates a `SUBMITTED` row inside a transaction holding both the user and
   project locks.
2. **Hand-off.** `sendSubmissionToAri` (`lib/ari.ts`) creates the ship. Failures
   are persisted to `Submission.ariSendError` rather than thrown — the
   submission stays `SUBMITTED` so the maker can retry from their project card.
3. **Review.** Ari reviews out-of-band and POSTs decisions to
   `/api/webhooks/ari`.
4. **Accounting.** The webhook applies the decision inside one transaction:
   approval awards credits, rejection records the reason, and a revert/requeue
   reverses any existing award. Every delivery is claimed via an
   `ariWebhookDelivery` receipt, so a replayed webhook can't pay twice.
5. **Fallback.** `bun run ari:sync` re-sends anything that never reached Ari
   and refreshes stale phases. It runs hourly via
   `.github/workflows/ari-sync.yml`.

### Time is awarded once

`lib/submission-accounting.ts` is the guard rail. Credits come from Hackatime
hours, so the same tracked time must never be counted twice. It takes a
per-user advisory lock and rejects a second submission over an already-reserved
source. A rejection always fails closed — an unknown or missing source is a
refusal, not a pass.

Keep this invariant intact. When adding a new path that creates, reopens, or
awards a submission, it must go through `assertSubmissionCanBeCreated` /
`assertSubmissionCanBeAwarded` and take the same locks.

## Environment

`FEATURE_ARI` gates the whole Ari integration. With it on, `ARI_PROGRAM_ID`,
`ARI_SIGNING_SECRET`, `ARI_WEBHOOK_SECRET` and the five `R2_*` vars are
required, and the app fails to boot in production if any are missing. See
`.env.example` for the annotated list.

`R2_PUBLIC_URL` is where uploaded images are publicly readable. The bucket has no
public r2.dev domain — the app streams uploads itself from `/api/images` — so
this is normally **derived from `AUTH_URL`** and you can leave it unset. Set it
only to override (e.g. a public bucket domain added later). It must be
reachable by Ari's infrastructure: Ari fetches thumbnails server-side during
review, so a loopback host means broken images for every reviewed project.
Startup validation warns about that, and the same base feeds the CSP.

Review itself is reviewer-only: makers see a one-word state on their ticket's
torn stub (in review, approved, changes asked, …) and never a link out to Ari.

## Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` / `build` / `start` | The app |
| `bun run lint` | ESLint |
| `bun test` | Unit tests |
| `bun run ari:sync` | Re-send stuck ships, refresh stale Ari phases |
| `bun run email:queue` | Drain the email queue |
| `bun run retention` | Run data retention |
| `bun run sync:airtable` | Mirror to Airtable |

## CI

`.github/workflows/ci.yml` typechecks, lints, and tests on every push and PR.
Secret scanning runs weekly. `ari-sync.yml` runs the Ari fallback hourly.
