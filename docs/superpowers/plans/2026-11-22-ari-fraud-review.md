# Plan: Ari-driven fraud review state

Status: ready for implementation — decisions confirmed 2026-11-22.

## Goal

Stop having an admin click "Move to fraud review". Instead, let Ari's fraud review own that step and have Embassy mirror Ari's `fraud_review` phase into `Submission.status = FRAUD_REVIEW`, keeping the maker-facing message, audit trail and team fan-out that exist today.

## Why this shape

The linked docs section (`https://ari.hackclub.com/docs/webhooks#status`) is Ari's *status lookup*, not a webhook. Two facts drive the design:

- Ari has no webhook for **entering** fraud review. The only fraud-related webhook is `review.fraud`, and it fires **after approval, for the "relay" mode only**, and never changes the ship (source: `docs/webhooks.md` in `@hackclub/ari`, and the upstream `FraudSection.svelte` / `rows.ts`).
- Ari's status endpoint returns `phase`, whose values include `fraud_review` ("held while the fraud check runs") — `docs/api.md:188-197`, `dist/types.d.ts:4`.

The only way to observe entry into that phase is therefore a status poll. Embassy already has one: `scripts/sync-ari.ts` calls `client.ships.status({ external_id: s.id })` hourly (`.github/workflows/ari-sync.yml:6`) for every open submission. It is the natural place to add this.

What stays true: Ari's approval webhook still settles the submission to `ACCEPTED` (the `review.approved` branch in `app/api/webhooks/ari/route.ts:335-342` guards on `isAwaitingReview`, which includes `FRAUD_REVIEW` — `lib/submission-status.ts:1`). The `review.fraud` branch stays exactly as it is: it records the verdict, score and checks and moves no money.

## Current state

- `FRAUD_REVIEW` is a `SubmissionStatus` only (`prisma/schema.prisma:99-105`, `577-658`). `Project` has no status field.
- The **only** writer is `markFraudReviewAction` (`app/actions/admin-projects.ts:562-648`), exposed through two admin controls:
  - `FraudReviewButton` in `app/(admin)/admin/projects/AdminProjectsClient.tsx:223-248`, rendered at 422-424.
  - `FraudReviewForm` in `app/(admin)/admin/projects/[id]/SubmissionForms.tsx:36-58`, rendered at 178-180 — including the comment at 45-47 that says Ari sends no webhook for this, which is the thing being retired.
- The action guards on `status === "SUBMITTED" && creditsAwarded === null`, fans out to open teammates, writes `reviewedById/reviewedAt/reviewReason`, audits `SUBMISSION_FRAUD_REVIEW`, revalidates, and calls `notifyMakerOfFraudReview` per row.
- Maker message: `fraudReviewMessage` (`lib/fraud-review.ts:1-7`), Slack copy in `lib/slack.ts:209`, DM in `lib/services/review-notify.service.ts:179`.
- `scripts/sync-ari.ts` already polls status, already has `lockSubmissionUser` + fresh-read transaction discipline for rejected decisions (150-180), and already has `openTeammatesOf` (94-100).
- No database migration is needed — the enum value and all columns already exist.

## Confirmed decisions

1. **Ari mode: before the second pass.** A reviewer approves, the ship waits for the fraud check, and only then does it go to the second pass. That means Ari does not send `review.approved` while the ship is in `fraud_review`, so our submission stays `SUBMITTED` until the final approval webhook settles it — exactly the window the manual button was covering. On a failed check Ari sends `review.rejected`, which the existing webhook branch handles.
2. **Remove the manual control outright.** Delete the action and both admin buttons in the same change; no `FEATURE_ARI` fallback.
3. **Keep the hourly sync cadence.** No cron change in this phase; revisit only if the delay to the maker message is a problem.
4. **Keep the current maker copy.** `fraudReviewMessage`'s "has been approved and is now in fraud review" is accurate in this mode, so `lib/fraud-review.ts` and `lib/slack.ts:209` stay untouched.

## Implementation

### 1. Extract a testable transition helper

Create `lib/services/ari-fraud-sync.service.ts` with a small exported function, e.g.:

```ts
markFraudReviewFromAri(submissionId: string, title: string, phase: string): Promise<boolean>
```

It does the guarded transition inside `prisma.$transaction`, mirroring `reopenForResend` in `scripts/sync-ari.ts:102-123`:

- `lockSubmissionUser(tx, userId)`, then re-read and require `isAwaitingReview(fresh.status)` and `fresh.creditsAwarded == null`. The caller skips rows already in `FRAUD_REVIEW`, so hourly runs cannot duplicate the transition.
- write to the lead and to `teamLeadSubmissionId: leadId, status: "SUBMITTED", creditsAwarded: null` teammates:
  - `status: "FRAUD_REVIEW"`
  - `reviewedAt: new Date()`, `reviewedById: null` (no human actor)
  - `reviewReason: fraudReviewMessage(title, shopUrl)`
  - `ariPhase: "fraud_review"`, `ariLastSyncAt: new Date()`
- one `AuditLog` per row: action `SUBMISSION_FRAUD_REVIEW`, `actorType: "SYSTEM"`, `actor: "ari"`, `beforeValue: { status: row.status }`, `afterValue: { status: "FRAUD_REVIEW", ariPhase: "fraud_review", ...(teamShipOf) }`, description naming Ari as the source.
- return whether it applied, so the script can notify only on a real transition.

Reason for extraction: `scripts/sync-ari.ts` executes on import, so its logic is hard to test directly. A service keeps the CLI a thin wrapper and gives `bun test src` a stable seam.

### 2. Wire it into the sync poll

In `scripts/sync-ari.ts`, after the `status` call at line 126 and before the generic `data` update:

- if `status.phase === "fraud_review"` and `s.status === "SUBMITTED"` and `s.creditsAwarded == null`:
  - call `markFraudReviewFromAri(s.id, s.title, status.phase)`;
  - if applied, `await notifyMakerOfFraudReview(...)` for the lead and the open teammates, increment a `fraudMarked` counter, and `continue` (the helper already wrote `ariPhase`/`ariLastSyncAt`).
- everything else behaves as today. Leave the `review.fraud` webhook branch untouched.
- add `fraudMarked` to the final summary log at 225-227.

Guards that must hold:

- Never mark when `creditsAwarded !== null` (a settled submission must not go backwards).
- Never mark when already `FRAUD_REVIEW` — hourly reruns must not duplicate the DM or the audit row.
- Re-read under the user lock so an approval webhook that lands at the same time wins deterministically; if the fresh row is no longer awaiting review, skip.
- Ari can skip the phase between two polls. That is fine — no message is better than a stale one.

### 3. Remove the manual path

- Delete `markFraudReviewAction` and its schema from `app/actions/admin-projects.ts:562-648`; drop imports that become unused (`fraudReviewMessage`, `notifyMakerOfFraudReview`, `getBaseUrl`, and `teamShipMates` only if nothing else uses it — check before removing).
- Delete `FraudReviewButton` from `AdminProjectsClient.tsx` (component, import, and the render at 422-424).
- Delete `FraudReviewForm` from `SubmissionForms.tsx` (component, import, render at 178-180, and the stale Ari-doesn't-send-a-webhook comment at 45-47).

Existing rows already in `FRAUD_REVIEW` need no migration: Ari's approval settles them (the approval branch accepts `FRAUD_REVIEW`), and the generic admin status dropdown can move them to `SUBMITTED`/`REJECTED` if needed.

### 4. Tests

- Add `lib/services/ari-fraud-sync.service.test.ts`:
  - marks a SUBMITTED, uncredited submission and its open teammates;
  - is a no-op when already FRAUD_REVIEW, when credits were awarded, or when a teammate is not open;
  - writes one audit row per row with a SYSTEM/ari actor and no `reviewedById`;
  - leaves the row alone when a concurrent change moved it out of the awaiting set.
- Add a focused test for the sync decision (pure predicate if extracted, otherwise a service-level call): `fraud_review` phase marks, other phases do not.
- Keep `app/api/webhooks/ari/route.test.ts:78-95` as-is — it already asserts the `review.fraud` branch writes no `status:`. Add one assertion that the service is *not* called from the webhook branch if that boundary ever changes.
- Keep `tests/fixtures/ari-webhook-delivery.ts:483-493` ("an approval settles a submission admins moved to fraud review") — rename it to drop "admins", since the state will now be Ari-driven.
- `lib/submission-accounting.test.ts:450-455` (a fraud review project cannot be resubmitted) stays valid.
- No test should call live Ari or use real secrets; follow the existing fixture/mock pattern in `tests/fixtures/ari-webhook-delivery.ts`.

### 5. Config / open-source rules

- No new env vars: `ships.status()` authenticates with `ARI_SIGNING_SECRET`, already in `.env.example:85-103` and the sync workflow.
- No secrets, internal hostnames, thresholds or prompts in the repository.
- No new production dependencies.

## Validation

There is no `bun run check` script in this repo; use the actual commands:

```sh
bunx tsc --noEmit
bun run lint
bun test src
bun run build
```

`bun run ari:sync` needs production credentials and a database, so it cannot be run in an open-source checkout — the service tests are the substitute. Record in the handoff which commands ran and any that were skipped.

## Out of scope

- Changing what Ari does with a failed fraud check. Ari's non-relay modes already send `review.rejected`, handled by the existing webhook branch.
- Changing `review.fraud` handling or the fraud fields (`ariFraudVerdict`, `ariFraudTrustScore`, `ariFraudChecks`).
- Changing the generic `setSubmissionStatusAction` or the admin attention panel.
- Editing the upstream Ari repositories.
