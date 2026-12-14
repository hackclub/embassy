# Program admin API v1

Each program (Embassy, TTY, later others) exposes this API; Thesis calls it to render the program's
admin pages. The program keeps its database, its personal-data rules and every side effect
(credits, shells, refunds, DMs, Unified push). Thesis never writes to a program's database.

- Base path: `<program site>/api/thesis/v1`. Embassy's existing `GET /api/v1/budget` feed stays
  exactly as it is (bearer token, see the Thesis README) and is not part of this API.
- Auth: every request is signed as described in `signing.md`. A program with
  `THESIS_ADMIN_SECRETS` blank answers 404 on every route.
- Wire format: JSON, UTF-8, snake_case keys, RFC 3339 UTC times (`2026-12-12T18:00:00Z`), dates
  `YYYY-MM-DD`. Ids are strings. Unknown request keys are rejected (`invalid`), unknown response
  keys are ignored by Thesis (additive changes do not need a new version).
- Versioning: the path carries the major version. Additive changes (new optional request keys,
  new response keys, new modules or actions) keep `v1` and bump `contract_version` minor in
  `/capabilities`. Removing or repurposing anything needs `v2`, served alongside `v1` until
  Thesis has moved.

## Common shapes

### Errors

Any non-2xx answer has this body (except the disabled-API 404, which has none):

```json
{ "error": { "code": "invalid", "message": "Reason must be 3 to 500 characters.", "field": "reason" } }
```

| HTTP | `code` | When |
| --- | --- | --- |
| 400 | `invalid` | body or query failed validation; `field` names the first bad one |
| 401 | `unauthorized`, `bad_signature`, `stale_timestamp`, `replayed` | signing checks (`signing.md`) |
| 403 | `forbidden` | role not allowed (e.g. a reviewer calling a module, pii without superadmin, an action the program reserves for superadmin) |
| 404 | `not_found` | no such record (also for records the role may not see) |
| 409 | `conflict` | state does not allow it (already banned, order not pending, balance would go negative). `message` says why, in words an admin can act on |
| 409 | `idempotency_conflict` | same `idempotency-key` with a different request |
| 409 | `in_progress` | same `idempotency-key` still running |
| 422 | `unsupported` | module or action not declared in capabilities |
| 429 | `rate_limited` | with `retry-after` header (seconds) |
| 500 | `internal` | message is generic; details stay in the program's logs |

`message` is plain English Thesis may show the person as is; it never contains personal data.

### Pagination

List routes take `limit` (1 to 200, default 50) and `cursor` (opaque string from the previous
page), and answer:

```json
{ "data": [ ... ], "next_cursor": "eyJpZCI6IjEyMyJ9" , "total": 1234 }
```

`next_cursor` is `null` on the last page. `total` is optional (`null` when counting is
expensive). Order is fixed per route and stated below; a cursor encodes the position, never an
offset into a changing list. A program may implement the cursor as a base64url offset at first
(TTY today) as long as Thesis cannot tell.

### Idempotency

Every POST, PUT, PATCH and DELETE carries `idempotency-key` (8 to 128 chars of
`[A-Za-z0-9_-]`). The program stores `(key_id, idempotency_key)` with the method, path, body hash,
status and response body for 24 hours, in its database. A repeat with the same request returns
the stored response with header `idempotent-replayed: true` and runs nothing. A repeat with a
different method, path or body is `409 idempotency_conflict`. A repeat while the first is still
running is `409 in_progress`. Thesis generates one key per user action and reuses it on retry.

### Money and currencies

- Real money: integer cents, keys ending `_cents`, with `currency` (`USD` unless stated).
- Program currency (Embassy stamps, TTY shells): `{ "amount": "12.50", "unit": "shells" }`, the
  amount a decimal string with the program's precision (Embassy stamps `0` places and worth 45
  cents each, TTY shells `2` places and worth 100 cents), so no float rounding crosses the wire.
  `unit`, precision and value come from `/capabilities`. Shop prices are in this currency;
  internal costs and grants are `_cents`.
- Region prices: `{ "region": "us", "available": true, "price": <money or currency amount> | null }`,
  `null` meaning the default price.

### People

```json
{ "id": "U0123ABCD", "slack_id": "U0123ABCD", "display_name": "ada", "avatar_url": "https://...", "pii": { ... } }
```

`id` is the program's own user id (Embassy cuid, TTY Slack id). `display_name` is the Slack display
name (or a neutral label such as `Hack Clubber`), never the legal name or email. Email counts as
personal data here, which is stricter than Embassy's admin pages today: admins no longer see it. `pii` is present only when the request has `x-thesis-pii: 1` (superadmin);
otherwise the key is absent, and the program must not even read those columns. `pii` may hold
`name`, `preferred_name`, `email`, `phone`, `address` (`line1`, `line2`, `city`, `state`,
`postal_code`, `country`), `birthday` is never sent (send `age_years` instead).

### Audit actor

Every mutation is attributed in the program's own audit log to the signed actor
(`x-thesis-actor`, `x-thesis-actor-slack-id`) with `via: "thesis"`. The program resolves the
actor to its own user by Slack id, then by email. Where a column needs a real user (Embassy's
`fulfilledById`, `reviewedById`) and the actor has no account, the program uses a dedicated
service user and keeps the Thesis actor's email (hashed, as Embassy's audit log does) in the audit
details. Programs keep their self-action guards (nobody bans, adjusts, refunds or reviews
themselves): they match the actor's Slack id or email to their own user.

### Authorization

Thesis is the single source of truth for who is superadmin, admin or reviewer (`roles.md`). A
program authorizes an admin API call from the signed claims alone and keeps no second admin list
that must also grant access:

- The workspace is bound by the key: each program has one secret per Thesis workspace, so a
  request that verifies under `x-thesis-key-id` comes from that program's workspace. There is
  no separate workspace header.
- `x-thesis-role` decides: `superadmin` and `admin` may call every module and action the
  program declares (minus each module's `superadmin` list for `admin`); `reviewer` gets
  `403 forbidden` on every route except `GET /capabilities`; `system` may call GET routes and
  nothing else.
- `x-thesis-pii: 1` is honoured only with `superadmin` (signing check 7).
- The actor (`x-thesis-actor`, `x-thesis-actor-slack-id`) is for the audit log and the
  self-action guards, never for granting access. The actor need not have an account or any role
  in the program.
- A program's own role table (TTY `roles`, Embassy admin flags) keeps gating only the program's
  own MCP server and any page that is not yet in Thesis; it never widens or narrows admin API
  access.

## Discovery

### `GET /capabilities`

Any role. Tells Thesis what to render.

```json
{
  "program": "tty",
  "name": "TTY",
  "contract_version": "1.0",
  "currency": { "unit": "shells", "label": "shells", "precision": 2, "usd_per_unit_cents": 100 },
  "regions": [ { "code": "us", "label": "United States" } ],
  "pii_fields": ["name", "email", "phone", "address"],
  "modules": [
    { "key": "users", "actions": ["list", "get", "ban", "unban", "flag", "unflag", "adjust_balance"] },
    { "key": "orders", "actions": ["list", "get", "fulfil", "reject", "cancel", "reopen", "note"], "superadmin": ["fulfilment"] }
  ]
}
```

A module listed is rendered; an action listed is offered. `superadmin` lists actions the program
reserves for superadmin (Thesis hides them from admins; the program still enforces it). Module
keys are the section names below. A module or action not in the list answers
`422 unsupported`.

## Common modules (both programs)

All need role `admin` or `superadmin` unless stated. Reviewers get `403` on every module route.

### overview

`GET /overview?range=7d|30d` -> `{ range, generated_at, metrics: [ {key, label, value, previous, unit: "count"|"hours"|"currency"|"usd_cents", change: {kind: "new"|"flat"|"up"|"down", pct}} ], queues: {key: count}, attention: [ {key, label, count, since, severity: "urgent"|"watch", href} ], trend: [ {day, ...counts} ] }`.
`href` is a Thesis-relative module path (`orders?status=pending`), never a program URL.

### users

- `GET /users?q=&status=active|banned|flagged&sort=joined|balance|approved_hours&limit=&cursor=`
  -> list of `{ ...person, joined_at, banned, open_flags, projects, approved_hours, balance: currency, roles: [] }`.
  `roles` is the program's own roles for display only (see Authorization).
  `q` matches Slack id, display name and (superadmin only, `pii=1`) real name and email.
- `GET /users/:id` -> `{ user: {...person, joined_at, banned, roles}, balance: {earned, adjustments, spent, reserved, available}, bans: [ {id, reason, by: person, at, lifted_at, lifted_by} ], flags: [ {id, note, by, at, cleared_at, cleared_by} ], projects: [project summary], orders: [order summary], referrals: {code, referred_by, referred_count} | null, activity: [activity entry], revert_shortfall?: currency | null }`.
  `revert_shortfall` (optional) is what `available` lacks to take back the credits of the user's latest
  approved submission if it were reverted, `null` when nothing would be short or nothing can be
  reverted. Thesis shows it as a warning before a revert; the program still answers 409 if a
  revert would go below zero and it does not allow that.
- `POST /users/:id/ban` `{reason: 3..500, expires_at?: time|null}` -> `{user}`. 409 if banned, self, or the program's owner.
- `POST /users/:id/unban` `{}` -> `{user}`.
- `POST /users/:id/flags` `{note: 3..500}` -> `{flag}`; `DELETE /users/:id/flags/:flag_id` -> `{flag}` (clears).
- `POST /users/:id/balance` `{amount: "-5.00", reason: 3..500, kind: "manual"|"correction"}` -> `{adjustment: {id, amount, reason, kind, by, at}, balance}`. 409 if the result goes below zero. Program caps (TTY: non-owner positive grants) answer 409 with the reason.
- `GET /users/:id/ledger?limit=&cursor=` -> list of `{id, amount, kind, reason, by, ref, at}` newest first.

### projects

Review decisions happen in Thesis review; these are the moderation actions around them.

- `GET /projects?status=&q=&limit=&cursor=` -> list of `{ id, title, owner: person, status, stage, approved_hours, tracked_hours, code_url, demo_url, screenshot_url, submitted_at, reviewed_at, updated_at, ship_id: "TH-12"|null, permanently_rejected: boolean }`. `status` values are the program's own, listed in `/capabilities` (`modules[].statuses`).
- `GET /projects/:id` -> `{ project: {...summary, description, hackatime_projects, ai_usage, history: [ {at, kind, detail} ], revert_shortfall?: currency | null} }`.
  `revert_shortfall` (optional) is the same figure as on the user, for this project's latest approved
  submission (fixture `project-detail-shortfall.json`).
- `POST /projects/:id/allow_reship` `{reason}` -> `{project}` (rejected -> changes). Not allowed when `permanently_rejected`.
- `POST /projects/:id/flag` `{reason}` / `POST /projects/:id/unflag` `{}` -> `{project}` (Embassy: withdraws from / resends to review).
- `POST /projects/:id/permanent_rejection` `{reason}` / `DELETE /projects/:id/permanent_rejection` -> `{project}`. Thesis also sets this itself through a permanent review rejection (`review-v2.md`); the program keeps one flag for both.
- `GET /projects/:id/submissions` -> `{data: [ {id, status, ship_id, phase, decision, approved_hours, credits_awarded: currency|null, unified: {record_id, sent_at, error}|null, created_at} ]}`.
- `POST /submissions/:id/resend` `{}` (send to review again), `POST /submissions/:id/unified_push` `{}`, `POST /submissions/:id/revert` `{reason, reverse_credits: boolean, remove_unified: boolean}`, `POST /submissions/:id/status` `{status, reason}` (program statuses that are admin-settable, listed in capabilities). Embassy only for now; TTY declares none of these.

### shop

- `GET /shop/items?q=&category=&active=&limit=&cursor=` -> list of `{ id, slug, name, description, image_url, category, price: currency|money, cost_cents: int|null, regions: [region price], stock: int|null, max_per_order, person_limit, physical, active, pinned, sort, created_at, updated_at }`. `stock: null` means untracked.
- `GET /shop/items/:id` -> `{item, orders: {pending, units}}`.
- `POST /shop/items` (item fields) -> `{item}`; `PATCH /shop/items/:id` (partial) -> `{item}`; `DELETE /shop/items/:id` archives (programs never hard-delete an item with orders) -> `{item}`.
- `PUT /shop/items/:id/regions` `{regions: [region price]}` -> `{item}`.
- `POST /shop/items/:id/stock` `{delta: int, reason}` -> `{item}` (only when the item tracks stock).
- `POST /shop/items/reorder` `{ids: [every id once]}` -> `{items}`.
- `GET /shop/categories` -> `{data: [{key, label, items}]}`; `PATCH /shop/categories/:key` `{label}`.
- `POST /shop/prices/bulk` `{changes: [ {item_id, region|null, price} ], dry_run: boolean}` -> `{changes: [ {item_id, region, before, after} ]}` (at most 500).
- `GET /shop/settings` / `PATCH /shop/settings` -> program earn rate and related (`{earn_rate: currency per hour, ...}`); typically superadmin-only.

### orders

- `GET /orders?status=pending|fulfilled|rejected|cancelled|refunded&q=&limit=&cursor=` (pending oldest first, the rest newest first) -> list of `{ id, item: {id, name}, quantity, cost: currency, paid_cents?, value_cents, region, status, status_note, user: person, created_at, updated_at, has_fulfilment_note }`.
  `paid_cents` (optional) is what the currency spent is worth in dollars, for example stamps at the program's rate; `value_cents` is what fulfilling the order costs.
- `GET /orders/:id` -> `{ order: {...summary, ship_country, country_mismatch, history: [...]}, user: {...person, balance}, other_orders: [...], activity: [...] }`. The fulfilment note is not in it.
- `POST /orders/:id/fulfil` `{note?: string, fulfilment_note?: string}`; `POST /orders/:id/reject` `{reason}` (refunds); `POST /orders/:id/cancel` `{reason?}` (refunds); `POST /orders/:id/refund` `{reason, amount?: currency}`; `POST /orders/:id/reopen` `{}` -> `{order}`. Each is a state-machine step; a wrong state is 409.
- `GET /orders/:id/fulfilment` (superadmin, `pii=1`) -> `{ order_id, fulfilment_note, recipient: pii }`. The program logs the read in its audit log before answering.
- `PUT /orders/:id/fulfilment` (superadmin) `{fulfilment_note}` -> `{order}`.
- `POST /orders/:id/notes` `{note}` -> `{note: {id, note, by, at}}` (staff-only note, never shown to the maker).
- `POST /orders/:id/ship` `{actual_cost_cents, note?}` (Embassy: fulfil as shipped, recording the real cost).
- `POST /orders/:id/grant` `{grant_cents, reason}` / `DELETE /orders/:id/grant` (Embassy: move to or from the HCB card-grant queue).
- `POST /orders/fulfil` `{ids: [..], note?}` bulk fulfil, answers `{fulfilled: [ids], skipped: [ {id, reason} ]}`.
- `GET /orders?queue=manual|grants` (Embassy queues; listed in capabilities as `modules[].queues`). Contract 1.1 drops the `passports` queue: those orders stay in Embassy (see Fulfilment below).
- `POST /grants/export` `{mark_fulfilled: boolean, ids?: [..]}` (superadmin, `pii=1`) -> `{csv: "...", orders: [ids]}` (HCB card-grant CSV; a person uploads it to HCB). Without `ids` every pending grant order is exported; with `ids` (1 to 100) only those, and an id that is not a pending grant order is left out of the CSV and of `orders`.

#### Fulfilment (contract 1.1, additive)

What the Thesis Fulfillment tab reads. Every key below is optional for a program; Thesis shows
what it gets.

- Order summaries may carry `fulfilled_at` (time or `null`), `fulfilled_by` (person or `null`, the
  staff member who fulfilled it; Slack display name only, like every person), `category` (the
  item's category or `null`), `fulfilment_method` (`"shipped"`, `"grant"` or `null`) and
  `proof_url` (an `https://` tracking or proof-of-delivery link, or `null`). None of these is
  personal data: a program must not put an address in `proof_url`.
- `GET /orders` also takes `item` (item id), `category`, `region` and `min_age_days` (0 to 3650:
  orders placed at least that many days ago). Unknown values match nothing; they are not errors.
- `GET /orders/window?weeks=4..52&target_days=1..365` (action `window`, defaults 12 and 14) ->
  ```json
  {
    "generated_at": "2026-12-13T12:00:00Z", "weeks": 12, "target_days": 14,
    "open": { "count": 9, "oldest_at": "2026-11-20T09:00:00Z", "past_target": 3,
      "buckets": [ { "key": "0_3", "min_days": 0, "max_days": 3, "count": 4 }, ... ] },
    "fulfilled": { "count": 41, "median_hours": 52.5, "p90_hours": 300.0 },
    "series": [ { "week": "2026-09-21", "placed": 5, "fulfilled": 3 }, ... ],
    "fulfillers": [ { "user": { "id": "...", "slack_id": "U...", "display_name": "ada", "avatar_url": null }, "fulfilled": 12 } ]
  }
  ```
  `open` may also carry `units` (items across the pending orders, quantities summed) and `cost`
  (a currency amount: what the pending orders cost the makers, in the program's own currency);
  Thesis shows them as "Prizes to post" and the amount committed, and hides a card it is not sent.
  `open` counts pending orders now, by age since `created_at`, in the fixed buckets `0_3`,
  `3_7`, `7_14`, `14_30`, `30_plus` (`min_days` inclusive, `max_days` exclusive, `null` for the
  last); `past_target` is pending orders older than `target_days`. `fulfilled` covers orders
  fulfilled inside the range (time from `created_at` to `fulfilled_at`; `null` hours when there
  are none). `series` has one row per week (Monday, UTC), oldest first, `weeks` rows ending with
  the current week: orders placed and orders fulfilled that week. `fulfillers` covers the same
  range, most first, at most 20, and leaves out fulfilments with no recorded person.
- `POST /orders/:id/fulfil` also takes `proof_url`; `PUT /orders/:id/proof` `{proof_url: string|null}`
  (action `proof`) sets or clears it on any order -> `{order}`. `proof_url` must be `https://`, at
  most 500 characters, else `400 invalid`.
- `POST /orders/fulfil` (bulk) is idempotent per order: an order that is no longer pending lands in
  `skipped` with a reason, never an error, so a retried bulk call changes nothing twice. Programs
  run the same side effects as the single fulfil (audit entry, maker DM).
- `POST /orders/:id/ship` also takes `proof_url` (a tracking link, same rules as above) and may
  answer `over_internal_cost: true|false` beside `{order}` (`orderShip`): the cost entered is above
  what the program expected for the buyer's region. It is a warning; the order is shipped either
  way. Shipping runs the same side effects as fulfilling (audit entry, maker DM).
- `GET /orders/:id/fulfilment` answers `orderFulfilment` (fixture `order-fulfilment.json`): the
  recipient's name, phone and shipping address. It is never part of a list, the program logs every
  read, and Thesis forwards each read to the program and never caches it (its admin read cache
  skips every `fulfilment` action), so each "Show address" in Thesis is one audited read.
- `POST /grants/export` is the same CSV for every program: header `email,amount_cents,purpose,
  instructions,one_time_use,pre_authorization_required,invite_message,merchant_lock,category_lock,
  keyword_lock,banned_merchants,banned_categories`, rows joined by `\r\n` with no trailing line end,
  one row per maker email and purpose (amounts summed), a purpose being the item name without a
  leading dollar amount or a trailing bracket, at most 30 characters, cells starting with `=`, `+`,
  `-` or `@` prefixed with `'`. A row without a valid email or a positive amount refuses the whole
  export with `409 conflict` that names the order ids but never the email. TTY (1.1) declares it
  too: its grant orders are pending orders for prizes that are not physical, the amount is the
  order's `value_cents`, and the admin's own orders are left out; reading the makers' emails counts
  against TTY's hourly personal-data limit (one read per maker) and is logged as `identity.read`.
- An order a program keeps for its own tools (Embassy: passports and Hack Club ID cards) is not an
  order of this API: it is never listed, counted in `/orders/window`, readable, actionable or put
  in a grant CSV, and answers `404` like an order that does not exist. A queue for it is not
  declared and `?queue=` with its name is `400 invalid`.

### budget

The existing feed (`GET /api/v1/budget`, bearer) stays the source for the Thesis Budget tab. This
API adds the admin writes the Budget page needs, mirroring what Embassy's admin did:

- `POST /budget/entries` `{occurred_on, memo, amount_cents, category}` -> `{entry}` (manual).
- `PATCH /budget/entries/:id` `{category?, excluded?, exclude_reason?}` -> `{entry}`; `DELETE /budget/entries/:id` (manual only).
- `POST /budget/orders/:id/exclude` `{excluded, reason}` -> `{order}`.
- `POST /budget/sync` `{}` -> `{synced_at}` (pull HCB now).

Category values are the feed's (`INCOME`, `FULFILLMENT`, `EXTERNAL`, `FINE`, `TRANSFER`, `OTHER`).

### activity

`GET /activity?target=&actor=&action=&limit=&cursor=` (newest first) -> list of
`{ id, actor: person|{email}, via: "thesis"|"app"|"mcp", action, target, user: person|null, details: {}, at }`.
`action` uses the program's own dotted vocabulary. `details` never holds personal data.

### team

Roles inside the program (who may use the program's own MCP or legacy tools). Superadmin only.

- `GET /team` -> `{members: [ {...person, role, granted_by, granted_at} ], roles: [...]}`.
- `PUT /team/:id` `{role}` / `DELETE /team/:id`.

### settings

`GET /settings` -> `{ settings: [ {key, label, type: "boolean"|"integer"|"decimal"|"string"|"select", value, options?, min?, max?, superadmin: boolean} ] }`;
`PATCH /settings` `{key: value, ...}` -> same shape. Only keys the program lists; secrets are
never in this list.

## Program modules

Declared through `/capabilities` only by the program that has them.

### referrals (TTY; Embassy if it has referrals)

- `GET /referrals?flagged=1&q=&limit=&cursor=` -> list of `{ referrer: person, code, referred, active, earned: currency, latest_at, flags: [ {code, title, detail} ] }` plus `totals`.
- `GET /referrals/:referrer_id` -> `{referrer, referred: [ {...person, referred_at, approved_hours, active} ]}`.
- Reward amounts live in `settings` (`referral_reward_active`, `referral_reward_passive`).

### challenges (TTY)

- `GET /challenges` -> `{data: [ {slug, title, description, multiplier, starts_at, ends_at, active, running, entries, shipped} ]}`.
- `POST /challenges` / `PATCH /challenges/:slug` (title, description, starts_at, ends_at, multiplier, active).

### analytics

- `GET /analytics?range=7d|30d|all` -> `{ range, series: [ {key, label, unit, points: [ {day, value} ]} ], tables: [ {key, label, columns: [ {key, label, unit} ], rows: [ {} ]} ] }`.
  Generic on purpose: Thesis draws whatever series and tables the program sends, so each
  program keeps its own metrics (TTY funnel, traffic, liability; Embassy passports, stamps).

### unified (TTY)

- `GET /unified?status=&limit=&cursor=` -> list of `{project_id, project_title, status, attempts, last_error, airtable_record_id, next_attempt_at, sent_at}` (never the payload).
- `POST /unified/:project_id/retry` `{}` -> `{push}`; `409 conflict` while a push is running, `404` when the project has no queued push.
- `status` is one of `pending`, `sending`, `sent`, `dry_run`, `failed`, `cancelled`. Fixtures: `unified-list.json`, `unified-retry.json`.

### Embassy-only modules

See `admin-api-v1-embassy.md`: `journals`, `passports` (orders, shipments, batches), `organizers`
(orgs and YSWSes), `raffle`, `home` (banners and pinned projects), `messaging` (Slack outreach,
campaigns, direct DMs, channel posts), `operations` (Unified queue, email queue, Airtable sync),
`sessions` (mass sign-out), `mcp_tokens`.

### review_history (programs whose past reviews were decided outside Thesis)

Lets a superadmin pull a program's finished reviews into Thesis, so Compare and Insights start with
the program's real history. Declared as module `review_history` with action `list`.

- `GET /review-history?limit=&cursor=` -> `{ records: [ review-import-v1 ], next_cursor }`
  (`admin-api-v1#/$defs/reviewHistoryPage`, fixture `review-history.json`). Role `admin` or
  `superadmin`; `reviewer` and `system` get `403`. Oldest first, `limit` 1 to 200 (default 50), the
  cursor opaque as under Pagination, `next_cursor: null` on the last page.
- Every record is one finished version (`approved`, `changes`, `rejected`, `withdrawn` or
  `reverted`) exactly as the history import reads it (`review-v2.md`, History import), with the same
  `external_id` and project fields the program sends at ingest so imported and new ships line up.
- No personal data, whatever the role: `ship.authors` is `[]`, there is no maker block, and a
  reviewer is `{ email: "", slack_id, name: <display name> }` where only a Slack id is known.
- Thesis (`POST /api/programs/:slug/review/import/pull`, superadmin only) pages through the route
  and imports each page the way the NDJSON import does, so it is idempotent on
  `(external_id, version)`. It needs no import window and sends nothing to the program.

### mcp_tokens (both)

Each program keeps its own MCP server, so token management stays per program.
`GET /mcp_tokens` -> list of `{id, name, owner: person, scopes, display, created_at, expires_at, last_used_at, revoked_at}`;
`DELETE /mcp_tokens/:id` revokes. Creating a token stays in the program's own UI (the plaintext
must never pass through Thesis).

## Fixtures

`fixtures/admin-api/*.json`, validated by `schemas/admin-api-v1.schema.json` through
`node validate.mjs`. Each fixture is `{ "schema": "<schema file>#/$defs/<shape>", "description",
"request": {method, path, query, body}, "body": <response> }`.
