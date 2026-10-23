# Slack consent DM and channel invite — design

Date: 2026-10-23

## Problem

We want to start sending Embassy updates over Slack. Before any of that, two things
need to be true: people know the bot may DM them and can stop it, and people who want
the updates channel can join it from the same message. Hack Clubbers are sensitive
about unsolicited DMs and about being added to channels they did not ask for, so the
first message has to be one message, clearly identified, easy to ignore, and easy to
stop.

This is the first slice of the updates infrastructure. The database records and the
send path built here are reused when the DM becomes automatic at signup.

## Goals

- DM every user who has a linked Slack ID, once.
- One primary action: join the updates channel.
- One opt-out: stop all DMs from the bot, including review results.
- Never fail a batch because one person is missing, deactivated, or a bot.
- Be resumable: an interrupted run continues where it stopped, and no one gets a
  second copy.
- Leave a durable record of who was messaged, when, and what they chose.

## Non-goals

- Sending update broadcasts. This slice only collects the audience and the setting.
- Automatic DM at signup. Follow-up slice, reusing the queue and send functions
  built here.
- A participant-facing preferences page. The opt-out link lives in the DM itself;
  a `/me` toggle can come later.
- Email or any second channel.

## Decisions

| Decision | Choice |
| --- | --- |
| Consent model | Opt-out. `ALLOWED` is the default; `DENIED` stops everything. |
| First contact | One DM to everyone with a Slack ID, sent from an admin page. |
| Join behavior | Button calls `conversations.invite`. Clicking is consent. |
| Opt-out scope | One switch: no DMs at all, including review results. |
| Failure policy | Permanent Slack errors mark the person unreachable and are never retried. |
| Send driver | Admin page with batched server actions, not an in-request full run. |

Silence means `ALLOWED`, which matches current behavior: review DMs already go to
everyone with a Slack ID. The DM is a notice plus two choices, not a permission
request.

## Data model

Additive only.

```prisma
enum SlackDmConsent {
  ALLOWED
  DENIED
}

enum SlackOutreachStatus {
  QUEUED
  SENDING
  SENT
  FAILED
  UNREACHABLE
  SKIPPED
}

enum SlackOutreachRunStatus {
  RUNNING
  PAUSED
  DONE
  CANCELLED
}
```

On `User`:

- `slackDmConsent SlackDmConsent @default(ALLOWED)`
- `slackDmConsentAt DateTime?` — when the current value was last written
- `slackDmConsentSource String?` — `dm`, `dashboard`, `signup`
- `slackChannelJoinedAt DateTime?` — set when an invite succeeds
- `slackUnreachableAt DateTime?`
- `slackUnreachableReason String?` — Slack error code
- `slackOutreach SlackOutreach?`

`SlackOutreach` — one row per user, the idempotency key for the campaign:

- `id`, `userId @unique`, `runId String?`
- `status SlackOutreachStatus @default(QUEUED)`
- `attempts Int @default(0)`
- `errorCode String?`, `messageTs String?`, `channelId String?`
- `createdAt`, `lastAttemptAt DateTime?`, `sentAt DateTime?`
- indexes on `[runId, status]`, `[status, createdAt]`

`SlackOutreachRun` — progress, cancel, and audit context:

- `id`, `startedByUserId String`
- `status SlackOutreachRunStatus @default(RUNNING)`
- `cancelRequestedAt DateTime?`, `createdAt`, `finishedAt DateTime?`

`startedByUserId` is a plain string, not a relation: the run is an audit record and
should survive a user deletion.

## Message

Two buttons, no third option.

> Hey — it's the Embassy team. We've started a channel for updates, and we'll
> sometimes DM you things worth a look: deadlines, new features, that kind of thing.
> You can stop DMs any time.
>
> **[Join the channel] [Stop DMs from Embassy]**

After a successful join, the original message is replaced with:

> You're in the channel. Updates land there first. DMs stay on unless you stop them.
>
> **[Stop DMs from Embassy]**

After opting out:

> Done — no more DMs from Embassy, including project review results. Those will show
> on your dashboard instead.
>
> **[Turn DMs back on]**

The opt-out confirmation keeps a button so the choice is reversible without staff
intervention. Re-enabling sets `ALLOWED` and records a new timestamp.

All user-controlled text is escaped with the existing `escapeMrkdwn`. The message has
no names, scores, or submission details.

## Send flow

### Queue

`queueSlackOutreachAction`, ADMIN and above:

```ts
where: {
  slackId: { not: null, notIn: [""] },
  slackDmConsent: "ALLOWED",
  slackUnreachableAt: null,
  slackOutreach: { is: null },
}
```

`createMany({ skipDuplicates: true })` keyed on `userId`. Clicking twice inserts
nothing new. The action creates a `SlackOutreachRun` when it adds rows and returns
the counts.

### Batch

`runSlackOutreachBatchAction`:

1. Recover rows stuck in `SENDING` for more than ten minutes back to `QUEUED`.
2. Claim up to fifteen rows in one statement:

   ```sql
   UPDATE "SlackOutreach" SET status = 'SENDING', "lastAttemptAt" = now(),
     attempts = attempts + 1
   WHERE id IN (
     SELECT id FROM "SlackOutreach"
     WHERE status IN ('QUEUED', 'FAILED') AND attempts < 3
     ORDER BY "createdAt"
     LIMIT $1
     FOR UPDATE SKIP LOCKED
   )
   RETURNING id, "userId"
   ```

3. For each row, re-read the user's consent and `slackId`. `DENIED` becomes
   `SKIPPED` with `errorCode = "consent_withdrawn"`, and no Slack call is made.
   Otherwise send and write the outcome. Sleep 1100 ms between sends. Stop early
   when the active run has `cancelRequestedAt`.
4. Return `{ sent, failed, unreachable, remaining }`.

The active run is the newest `SlackOutreachRun` with status `RUNNING`. The queue
action creates one when it adds rows; the batch reuses it. Concurrent batches are
harmless because the claim is atomic, but they share one run row. Cancelling sets
`cancelRequestedAt` and `status = CANCELLED`; the next batch stops before its first
send.

`AuditLog` records queueing, cancel, run start and finish, and every consent change
with the actor. Individual sends are not audited; `SlackOutreach` is the record.

The admin client calls the action repeatedly until `remaining` is zero, cancels, or
the tab closes. Because the queue lives in Postgres, closing the tab pauses the run
rather than losing it. Two admins or a double click cannot double-send: the claim is
atomic and `SKIP LOCKED`.

`client_msg_id` is set to the outreach row id, so a retry after a crash between
`chat.postMessage` and the database write is dropped by Slack when it can be.

### Sending

`conversations.open({ users: slackId })`, then `chat.postMessage` to the returned
channel with the two buttons. Store `messageTs` and `channelId` for later edits.

Missing `slackId` is impossible by construction (the queue excludes it), but the send
path still checks and marks `SKIPPED` rather than calling Slack.

## Interactivity

`POST /api/webhooks/slack/interactivity`, Node runtime.

Every entry point — queue, batch, cancel, and this route — returns early when
`FEATURE_SLACK_OUTREACH` is off.

- Read the raw body with the existing `readBodyWithLimit` (100 KB cap) and decode it
  as UTF-8 once; signature verification and parsing must use the same bytes.
- Reject when `X-Slack-Signature` does not match
  `v0=HMAC_SHA256(secret, "v0:" + timestamp + ":" + rawBody)`, compared with
  `timingSafeEqual`.
- Reject timestamps more than five minutes from now.
- Respond `200` immediately; do the work in `after()`.
- Parse `payload` from the form body as `block_actions`.

Actions:

| `action_id` | Effect |
| --- | --- |
| `outreach_join_channel` | Invite the clicking user, set `slackChannelJoinedAt`, replace the message with the joined state. |
| `outreach_deny` | Set `DENIED`, `slackDmConsentAt`, `slackDmConsentSource = "dm"`, replace the message with the opt-out state. |
| `outreach_allow` | Set `ALLOWED` and timestamps, confirm in the message. |

Identity comes from `payload.user.id`, never from the button value. The value carries
the outreach id for correlation; if it does not belong to that Slack user, ignore the
click and log it.

Invite results:

- success or `already_in_channel` → joined state.
- `user_not_found`, `users_not_found`, `user_disabled`, `user_not_visible`,
  `cannot_dm_bot` → mark the person unreachable and show the fallback link.
- everything else (`not_in_channel`, `missing_scope`, `channel_not_found`,
  `is_archived`) → keep the opt-out button, add a line with a
  `https://slack.com/app_redirect?channel=<SLACK_UPDATES_CHANNEL_ID>` link.

Message edits use `response_url` with `replace_original: true`; if that fails, fall
back to `chat.update` with `container.channel_id` and the stored `messageTs`. Edit
failures are logged, never surfaced to the clicker.

Repeated clicks are safe: setting the same consent value twice is a no-op, and
`already_in_channel` is treated as success.

## Not on Slack

This is the failure class the feature exists to survive.

| Class | Codes | Action |
| --- | --- | --- |
| Permanent | `user_not_found`, `users_not_found`, `user_disabled`, `user_not_visible`, `cannot_dm_bot`, `invalid_users`, `cannot_dm_self` | `UNREACHABLE`, write `slackUnreachableAt` + reason, never retry |
| Transient | `ratelimited`, `rate_limited`, `internal_error`, `fatal_error`, `service_unavailable`, HTTP 429, 5xx, timeout | back to `QUEUED`, retry next batch, stop at 3 attempts |
| Config | `invalid_auth`, `not_authed`, `token_revoked`, `token_expired`, `not_allowed_token_type`, `missing_scope` | abort the batch, mark nobody, show the error in the admin page |

Honor `Retry-After` on 429, capped at thirty seconds. Every send is wrapped per
person; an unexpected throw marks that row `FAILED` and the batch continues.

`notifyMakerOfReview` gains a guard: skip when `slackDmConsent = DENIED` or
`slackUnreachableAt` is set, and log the skip. This is a deliberate behavior change
for people who opt out.

## Local dev only

Nothing in this feature may reach production from a dev machine.

- `SLACK_OUTREACH_ALLOWED_SLACK_IDS` is a comma-separated allowlist.
- When `NODE_ENV !== "production"`, a missing or empty allowlist means the batch
  sends nothing. Only listed Slack IDs receive DMs; everyone else is marked
  `SKIPPED` with `errorCode = "not_allowlisted"` and no Slack call is made.
- During development the allowlist contains exactly the developer's own Slack ID,
  set in the untracked `.env`. Participant IDs never appear in the repository or in
  `.env.example`.
- In production the same variable acts as a pilot allowlist; empty means every
  eligible user.
- The admin page shows a banner when the allowlist is active.
- Tests mock every Slack call. No test, seed, or dev action talks to the Slack API.

The Slack token used while developing must belong to a dev workspace app. If `.env`
points at the production app, the allowlist still prevents sends, but rotating or
swapping the token is the safer setup.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `FEATURE_SLACK_OUTREACH` | `false` | Independent of review DMs; a deployment that never sets it never queues or sends outreach |
| `SLACK_SIGNING_SECRET` | empty | Interactivity signature verification |
| `SLACK_UPDATES_CHANNEL_ID` | empty | Channel to invite to; blank disables the join button |
| `SLACK_OUTREACH_ALLOWED_SLACK_IDS` | empty | Restricts who can receive outreach. Empty blocks all sends outside production |

Required bot scopes: `chat:write`, `im:write`, `channels:manage` for a public channel
(`groups:write` for a private one). The bot must be a member of the channel.

Slack app configuration needs the interactivity request URL pointed at
`/api/webhooks/slack/interactivity`. Document both in `.env.example` and the README.

`lib/env.ts` gets a cross-field check: `FEATURE_SLACK_OUTREACH=true` requires
`SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, and `SLACK_UPDATES_CHANNEL_ID`. Outside
production, a missing allowlist is a boot warning and a hard block on sending.

## Files

- `prisma/schema.prisma` + migration
- `lib/slack-api.ts` — transport, `SlackApiError`, error classification
- `lib/slack-outreach.ts` — message builder, send, consent transitions
- `lib/slack-interactivity.ts` — signature verification and action handling
- `app/api/webhooks/slack/interactivity/route.ts`
- `app/actions/slack-outreach.ts` — queue, batch, cancel
- `app/(admin)/admin/slack/page.tsx`, `SlackOutreachClient.tsx`
- `app/(admin)/admin-nav.tsx` — nav entry
- `lib/services/review-notify.service.ts` — consent guard
- `lib/env.ts`, `.env.example`
- `lib/slack.ts` — reuse `escapeMrkdwn`, `buildReviewDm` stays untouched

## Testing

`bun test` covers the logic we depend on:

- builder: two buttons, correct `action_id`s, escaping, no user data
- classification: every code above maps to permanent, transient, or config
- signature: valid, wrong secret, tampered body, stale timestamp
- consent transitions: deny, allow, repeated deny, deny then allow
- route: mocked Slack, join success, `already_in_channel`, invite failure fallback,
  opt-out, click by a different Slack user ignored
- queue: idempotent enqueue, and the claim query is checked as SQL shape (the
  concurrency behaviour is verified manually against local Postgres, since the unit
  suite mocks Prisma)
- allowlist: outside production an empty allowlist sends nothing, and a recipient
  outside the list is skipped without a Slack call

Every Slack call in tests is mocked; the suite never reads a real bot token or hits
`slack.com`.

No tests for the admin visual layer.

## Rollout

1. Use a dev Slack workspace app first. Set the three variables plus the allowlist
   to your own Slack ID. Confirm a batch of one reaches you and nobody else.
2. Open `/admin/slack`, confirm the audience count against a manual `count()`.
3. Queue, then send one batch of fifteen. Click every button, confirm the database
   rows and the message edits.
4. Switch to the production app and remove the allowlist only when the behaviour is
   verified. Send the rest in batches. Expect roughly a minute per seventy people at
   1.1 s spacing; a five-thousand-person list takes over an hour, which is intended.
5. Verify a `DENIED` participant no longer receives review DMs.

## Risks

- A crash between `chat.postMessage` and the row update can produce a duplicate. The
  window is one database write, and `client_msg_id` makes Slack drop it when it can.
- Mass DMs can lead to users reporting the bot. The mitigations are one message ever,
  a visible opt-out, and one per second.
- Opt-out by default is a soft opt-in. It is defensible for service messages and
  existing users, but the first update broadcast should still be rare and clearly
  useful, or people will opt out wholesale.
- Stale `slackId` values from HCA are expected. They land in `UNREACHABLE` and stop
  costing Slack calls.
- `conversations.invite` fails if the bot is not in the channel. The fallback link
  keeps the click useful, and the admin page surfaces the error count.
