# Review contract v2 (additive over the Ari-compatible v1)

Programs send ships to Thesis and receive signed webhooks back. v1 is the Ari wire format and does
not change: Embassy's `@hackclub/ari` 0.1.1 client and its webhook route keep working with only the
base URL changed, except that its body-only ingest signature needs the program's legacy signing switch
(see the table). v2 adds stage events, the full review on approval, a payload version, a per-ship
sequence number and a full status read. Nothing in v1 is removed or repurposed.

## v1, frozen

| Direction | Route / event | Notes |
| --- | --- | --- |
| program -> Thesis | `POST /api/ingest/:programId` | Ari ship payload. `x-ari-timestamp` (unix seconds) and `x-ari-signature` = hex HMAC-SHA256 of `ts.body`, within 300 s; each signature is accepted once (a replay is `401 invalid_signature`). A body-only signature (what `@hackclub/ari` 0.1.1 sends, no timestamp) is refused unless an admin turned on legacy signing for the program (`programs.ingest_legacy`, Settings). Answers `{status: "accepted"\|"duplicate", id}`, `409 already_queued`, `422 invalid_payload` with `field`, `401 invalid_signature`, `404 unknown_program` |
| program -> Thesis | `POST /api/ingest/:programId/withdraw` | `{external_id}` -> `{status: "withdrawn", id}` or `404 not_queued`. Signed as ship ingest |
| program -> Thesis | `GET /api/ingest/:programId/status?id=` or `?external_id=` | `Authorization: Bearer <ingest secret>` (the web relay forwards it to core as `x-ari-authorization`). Answers `{id, external_id, version, phase, decision}` |
| Thesis -> program | webhook POST | headers `x-ari-timestamp`, `x-ari-delivery-id`, `x-ari-signature` = hex HMAC-SHA256 of `ts.deliveryId.body`. Events: `review.approved`, `review.changes`, `review.rejected`, `review.reverted`, `review.requeued`, `review.fraud`, `ship.updated` |

Constraints the 0.1.1 client puts on us, which v2 respects:

- Status `phase` must be one of `processing`, `fraud_review`, `review`, `under_review`,
  `second_pass`, `reviewed`, `withdrawn`, `reverted`; `decision` one of `approved`, `changes`,
  `rejected`, `null`. Extra keys are ignored.
- Webhook event names outside the seven v1 names reach the handler as
  `{event: "unknown", event_name, payload}`, so new names are safe; extra keys on v1 events pass
  through untouched.

A program that exposes the admin API should put its own project id in the ship's
`meta.project_id` (string). Thesis uses it to read `GET /projects/:id` from the admin API, for
example the `revert_shortfall` warning before a reviewer reverts an approval. Without it Thesis
shows no such warning.

Stage to v1 phase mapping (status and `ship_phase` below): `processing` while evidence is
gathered; T1 queue -> `review`; fraud (Robert) -> `fraud_review`; T2 -> `under_review`; T3 ->
`second_pass`; final -> `reviewed`; plus `withdrawn`, `reverted`.

## Endpoints and versions

A program may register several webhook endpoints, each with a `contract` (`1` or `2`) and an
optional event filter (list of event names; empty = all).

- A `contract: 1` endpoint receives only the seven v1 event names, byte-compatible with what it
  gets today (no v2 keys).
- A `contract: 2` endpoint receives every event below. v1-named events carry the v1 body plus the
  v2 envelope keys. Signing and headers are identical to v1 (`x-ari-*`), so the 0.1.1 verifier
  works on v2 deliveries.

## v2 envelope keys (on every event sent to a contract 2 endpoint)

| Key | Type | Meaning |
| --- | --- | --- |
| `payload_version` | `2` | the body shape version |
| `sequence` | integer >= 1 | per ship, strictly increasing across every event for that ship, gap-free per ship. A receiver stores the highest applied sequence per ship and ignores a delivery with a lower or equal one (it is a resend) |
| `occurred_at` | RFC 3339 UTC | when the thing happened, not when it was delivered |
| `id`, `external_id` | string | as v1: `TH-<n>` and the program's id |
| `ship_version` | integer | how many times this external id has shipped (the v1 status `version`) |
| `ship_phase` | v1 phase | phase after this event |
| `stage` | `t1` \| `fraud` \| `t2` \| `t3` \| `final` \| null | stage after this event |
| `actor` | `{email, slack_id, name}` or null | the Thesis person, `null` for system/Robert. `name` is the reviewer's Thesis display name |

Deliveries for one ship are attempted in order, one at a time (existing Outbound behaviour), so
sequence gaps only appear on an endpoint whose filter skips events; receivers must not require
contiguity across a filter.

## v2 events

| Event | When | Extra keys |
| --- | --- | --- |
| `review.claimed` | a reviewer claims the ship at a stage | `claim: {stage, expires_at}` |
| `review.released` | claim released, expired or taken over | `claim: {stage, reason: "released"\|"expired"\|"taken_over"}` |
| `t1.decided` | T1 decision | `t1` (stage block below). Followed by `review.changes` / `review.rejected` for those decisions |
| `fraud.sent` | ship sent to Robert | `fraud: {state: "sent", sent_at}` |
| `fraud.scored` | Robert scored it | `fraud` block (below). Score <= 4 is followed by `review.fraud` (verdict `failed`) and `review.rejected` with `rejection.reason: "fraud"`. Score >= 5 is followed by `review.fraud` (verdict `passed`) and the ship moves to T2 |
| `t2.decided` | T2 decision | `t2` block. `approved` moves to T3; `returned` goes back to T1; `changes`/`rejected` are followed by the v1 event |
| `t3.decided` | T3 decision | `t3` block. `approved` is followed by `review.approved`; `returned` goes back to T2 |
| `ship.withdrawn` | the program withdrew the ship (confirmation; no v1 counterpart) | none |
| `review.approved` | final approval (v1 name) | v1 body + `stages` (all stage blocks so far) + `permanent: false` |
| `review.changes` | changes requested at any stage | v1 body + `stages` + `returned_from` stage |
| `review.rejected` | rejected at any stage | v1 body + `stages` + `rejection: {reason: "review"\|"fraud", permanent: boolean, stage}` |
| `review.fraud` | fraud verdict (v1 name) | v1 body + `fraud` block |
| `review.reverted`, `review.requeued` | override (v1 names) | v1 body + `stages` |
| `ship.updated` | reviewer edited the ship (v1 name) | v1 body |

### Permanent rejection

`rejection.permanent: true` (only from T1 "reject permanently", or a T2/T3 reject the reviewer
marks permanent) means this project may never ship again. Thesis refuses a later ingest with the
same `external_id` with `409 {error: "permanently_rejected", id}`. The program must also block the
maker from reshipping that project in its own UI. `review.rejected` without the key, or with
`permanent: false`, keeps today's meaning (the maker may fix and reship). Fraud rejections are
always `permanent: false` (Robert's score decides them, not a Thesis reviewer); whether a fraud
reject blocks the project is the program's own rule.

## Stage blocks

All times RFC 3339 UTC, all durations whole seconds, all reviewer objects `{email, slack_id, name}`.

`t1`:

```
{ "stage": "t1", "decision": "approved" | "changes" | "rejected",
  "permanent": boolean, "reviewer": {...}, "decided_at": "...",
  "checklist": [ { "key": "repo_public", "label": "...", "result": "pass" | "fail" | "na" | "waived",
                   "note": "", "waiver": { "reason": "...", "by": "email" } | null } ],
  "findings_waived": [ { "rule_id": "repo.private", "reason": "...", "by": "email" } ],
  "note_to_maker": "", "internal_note": "" }
```

Checklist keys come from the program's stage config in Thesis; receivers must treat unknown keys
as data, not fail on them.

`fraud`:

```
{ "stage": "fraud", "state": "sent" | "scored" | "failed" | "skipped",
  "score": 1..10 | null, "verdict": "passed" | "failed" | null,
  "note": "", "sent_at": "...", "scored_at": "..." | null, "scored_by": "name" | null }
```

`verdict` is `failed` when `score <= 4`, `passed` when `score >= 5`. `skipped` is for a program
with Robert off (T1 approve goes straight to T2).

`t2`:

```
{ "stage": "t2", "decision": "approved" | "changes" | "rejected" | "returned",
  "permanent": boolean, "reviewer": {...}, "decided_at": "...",
  "hours": {
    "tracked_seconds": int, "approved_seconds": int,
    "seconds_breakdown": { "hackatime": int, "journals": int, "lapse": int, "program": int },
    "ai_seconds": int, "ai_over_third_justified": boolean,
    "challenge_seconds": int (optional) },
  "justification": {
    "hackatime": { "user_id": "123" | null,
                   "projects": [ { "name": "...", "from": "YYYY-MM-DD" | null, "to": "YYYY-MM-DD" | null, "seconds": int | null } ] },
    "lapse_links": [ "https://..." ],
    "alternate_tracking": [ { "kind": "journal" | "devlog" | "video" | "other", "url": "..." | null, "note": "" } ],
    "technical_features": [ "..." ],
    "deflation_reason": "",
    "ai_justification": "",
    "duplicate_justification": "", "update_justification": "", "age_justification": "",
    "additional": [ "..." ] },
  "handbook": { ...same keys as v1 review.justification... },
  "rules": [ { "rule_id": "just.deflation", "severity": "blocker" | "warning" | "hint", "state": "open" | "waived", "reason": "" } ],
  "note_to_maker": "", "internal_note": "" }
```

`handbook` is the Unified-handbook string form (`hackatime_projects`, `hackatime_user_id`,
`lapse_links`, `technical_features`, `deflation_reason`, `time_evidence`, `supporting_evidence`,
`hours_reasoning`, `additional_justification`, `unified_db_record`), exactly what v1
`review.justification` carries, so a program can push it to Unified unchanged.
`challenge_seconds` is optional: the part of `approved_seconds` that counts toward a program
challenge (TTY), never more than `approved_seconds`; absent when the program has no challenges.
`deflation_reason` is required when `approved_seconds < tracked_seconds`. AI time above a third of
`tracked_seconds` needs `ai_over_third_justified: true` and `ai_justification`.

`t3`:

```
{ "stage": "t3", "decision": "approved" | "returned" | "rejected",
  "permanent": boolean, "reviewer": {...}, "decided_at": "...",
  "verdict": "clean" | "fixed" | "returned",
  "spot_checks": [ { "criterion": 1, "result": "pass" | "fail" | "na", "note": "" } ],
  "rules": [ ...as t2... ], "note_to_maker": "", "internal_note": "" }
```

`stages` on v1-named events is the list of stage blocks in the order they happened for the
current ship version (a returned stage appears again when redone). `note_to_maker` on a `t3` block is optional (older
receivers never saw it) and set when T3 rejects; it is the note the final `review.rejected` carries.

## Full status (v2)

`GET /api/ingest/:programId/status?id=TH-12&v=2` (or `external_id=`), same bearer auth as v1.
Answers the five v1 keys (the 0.1.1 client still parses it) plus:

```
{ "id", "external_id", "version", "phase", "decision",
  "payload_version": 2, "sequence": int, "stage": "...",
  "permanent": boolean, "updated_at": "...",
  "claim": { "stage", "expires_at" } | null,
  "review": { "note_to_maker", "approved_seconds", "approved_minutes", "approved_hours",
              "minutes_breakdown", "seconds_breakdown", "justification": {handbook strings},
              "reviewer": {email, slack_id} } | null,
  "stages": [ ...stage blocks... ],
  "fraud": {fraud block} | null }
```

`sequence` is the last event sequence for that ship, so a program that finds its stored sequence
lower can recover without a manual settle: read status, apply it, store the sequence. Without
`v=2` the answer is exactly v1. `review` is present once a decision is final (approved, changes
or rejected) and is the same object the final webhook carried.

## History import

A program moves its past reviews into Thesis once, so the queue, Insights and the maker's history
start complete. One record per shipped version of a project, NDJSON (one JSON object per line,
UTF-8, `\n` separated), each line valid against `schemas/review-import-v1.schema.json`:

```
{ "external_id": "...", "version": 1, "submitted_at": "...",
  "ship": { ...the v1 ingest payload's ship object... },
  "status": { ...the status v2 answer without id, sequence, claim and payload_version... } }
```

- `status.external_id` and `status.version` must equal the line's own, else `mismatch`.
- Only finished versions: `status.decision` is `approved`, `changes` or `rejected`, or
  `status.phase` is `withdrawn` or `reverted`. A ship still open in the program is not
  imported (`not_final`); the program sends it through `POST /api/ingest/:programId` instead.
- Legacy reviews map onto stage blocks as best they can: a one-step review becomes a `t2` block
  (or `t1` for a rejection before hours were looked at), no `t3` block, `fraud: null` when
  there was no fraud review. Reviewer `email` may be the empty string when the program only knows
  a Slack id. Maker personal data stays out of `ship` (no `maker` block).
- `status.permanent: true` marks the project permanently rejected in Thesis, as a live
  permanent rejection does.

Thesis builds both routes (thesis-stages owns them); programs only send.

Two ways in, same body, same answer:

- `POST /api/ingest/:programId/import`, `content-type: application/x-ndjson`, signed with the
  program's ingest secret like ship ingest but with `x-ari-timestamp` required (signature over
  `ts.body`, 300 s). Accepted only while an admin of the program's workspace (or the superadmin)
  has opened history import in Thesis (Settings, open for 24 hours); otherwise
  `403 {error: "import_closed"}`. Review off: `404 unknown_program`.
- `POST /api/programs/:slug/review/import` from a signed-in admin or superadmin (the web
  upload). Reviewers get 403.

At most 1000 lines and 10 MB per request; larger histories are sent in several requests.
Idempotent on `(external_id, version)`: a version Thesis already holds, imported or live, is
counted in `skipped` and left unchanged, so a failed import is simply resent. Each line stands
alone: a bad line is reported and the rest are imported. A line repeating an earlier line's key in
the same request is `duplicate_line`. The answer (`review-import-v1#/$defs/answer`):

```
{ "imported": 2, "skipped": 1, "failed": 1,
  "errors": [ { "line": 4, "external_id": "...", "version": 1, "error": "not_final", "field": "status.decision" } ] }
```

`error` is one of `invalid_json`, `invalid_record` (with `field`), `not_final`, `mismatch`,
`duplicate_line`. Imported versions send no webhooks, are never sent to Robert and run no side
effects; in Thesis's event log they carry `data.imported = true`. `node validate.mjs
review-import-v1 history.ndjson` checks a file line by line before sending it.

## Receiver rules (Embassy, TTY)

- Verify `x-ari-*` as today; dedupe on `x-ari-delivery-id`; also skip a delivery whose
  `sequence` is not above the stored one for that ship.
- Side effects (credits, shells, referral and challenge rewards, Unified push, DMs) run only on
  `review.approved`, `review.changes`, `review.rejected`, `review.reverted`, `review.requeued`
  and are idempotent on delivery id. Stage events (`t1.decided`, `fraud.*`, `t2.decided`,
  `t3.decided`, claims) update display state only.
- A sync job may poll `status?v=2` for ships with no final event after N hours.

## Fixtures

`fixtures/review/*.json`, each validated by `schemas/review-webhook-v2.schema.json` or
`schemas/review-status-v2.schema.json`. v1 fixtures (`v1-*.json`) show what a contract 1 endpoint
receives and must keep parsing with the 0.1.1 client.
