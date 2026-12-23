# Thesis hours endpoint

`POST /api/thesis/hackatime` lets Thesis read a maker's own Hackatime time for the projects on a ship. It exists only while the Thesis integration is configured (`FEATURE_THESIS`, `THESIS_URL`, `THESIS_PROGRAM_ID`, `THESIS_SIGNING_SECRET`, `THESIS_WEBHOOK_SECRET`); otherwise it answers 404.

## Auth

Same scheme as the Ari-shaped webhooks, keyed with `THESIS_SIGNING_SECRET`:

- `x-ari-timestamp`: unix seconds. Anything more than 300 seconds from now is refused.
- `x-ari-signature`: lowercase hex HMAC-SHA256 of `${timestamp}.${rawBody}`.
- a signature already seen inside the window is refused as a replay (kept in Redis under `thesis:replay:` for 10 minutes so every instance sees it; in memory per instance when `REDIS_URL` is unset or Redis is down).

Every signature, timestamp or replay failure answers `401 {"error":"unauthorized"}`. Bodies over 16 KB answer 413. The signature must be exactly 64 hex characters. More than 600 requests a minute from one client answers 429.

## Request

```json
{
  "maker": { "hackatime_id": "123", "slack_id": "U0123ABCD", "email": "maker@example.com" },
  "projects": ["project name"],
  "start": "2026-09-01",
  "end": "2026-09-30"
}
```

`maker` needs at least one identifier. `projects` takes 1 to 20 names, matched case-insensitively. `start` and `end` are UTC days, end inclusive, at most 400 days apart. `ranges` is an optional boolean, `false` when left out. Anything else answers `400 {"error":"invalid_request"}` (or `invalid_json`).

## Response

```json
{
  "state": "ok",
  "projects": [
    { "name": "project name", "seconds": 5400, "days": null, "ai_seconds": null }
  ]
}
```

`state` is `ok`, `unknown_user`, `not_linked` (no stored Hackatime token) or `token_expired` (Hackatime rejected the stored token; there is no refresh). Non-ok states return `projects: []`. A Hackatime outage answers `502 {"error":"hackatime_unavailable"}`.

Only requested projects, counted inside the window, are returned. `days` is always `null` (totals only, no per-day split) and `ai_seconds` is always `null` because no authenticated Hackatime endpoint Embassy uses exposes categories. No names, emails, ids or other projects are ever returned.

With `"ranges": true` each project also has `first_at` and `last_at`: the first and last tracked moment inside the window, as ISO UTC in whole seconds, or `null` when there is none or it couldn't be read. A failed read of these never changes the status or the seconds. `archived_seconds` is the time inside the window on projects of that name the maker archived in Hackatime, `0` when there is none. `seconds` never includes it.

```json
{
  "name": "project name",
  "seconds": 5400,
  "days": null,
  "ai_seconds": null,
  "first_at": "2026-09-02T14:03:11Z",
  "last_at": "2026-09-18T20:41:57Z",
  "archived_seconds": 0
}
```

Each request makes one Hackatime projects read over the requested window, using the maker's own stored token; the rows it returns carry every project, so the requested ones are picked from that one answer. Asking for `ranges` adds one read of the project details.
