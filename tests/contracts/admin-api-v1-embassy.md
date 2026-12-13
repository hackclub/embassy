# Program admin API v1: Embassy modules

Embassy-specific modules, on top of the common ones in `admin-api-v1.md`. Same base path,
signing, errors, pagination and idempotency. Superadmin-only actions are listed in
`/capabilities` under `modules[].superadmin`; Embassy enforces them itself as well.

Embassy facts the common modules rely on:

- Currency: `{unit: "stamps", precision: 0, usd_per_unit_cents: 45}`. 10 stamps per approved
  hour, 11 with a valid zine (`settings.zine_bonus_enabled`).
- Ledger kinds: `earned`, `spent`, `adjusted`, `refunded` (the `CreditTransactionType` values,
  lower-cased on the wire). Adjustments: integer, `|amount| <= 100000`, may go negative; an
  admin cannot adjust their own balance.
- Bans: superadmin only. A ban zeroes the balance, cancels pending orders without refund,
  flags the user's projects, revokes tokens and sessions and withdraws open ships. Unban
  restores nothing. Embassy has no user flags, so `users` does not declare `flag`/`unflag`.
- Users have app roles `participant`, `organizer`, `admin`, `superadmin`; `PUT /team/:id`
  `{role}` changes them (superadmin; Embassy keeps its last-superadmin guard).
- Orders: statuses `pending`, `fulfilled`, `cancelled`; queues `manual`, `grants`. Passport and
  Hack Club ID orders (items with `separateQueue`, or category `passport` or `id`) are fulfilled in
  Embassy only and never reach this API: not in any list, count, window, detail, action, user
  detail or grant CSV. `POST /orders/:id/ship` and `/grant` keep Embassy's own rules: the grant
  cap is the stamps spent, and queueing or unqueueing a grant writes `SHOP_ORDER_GRANT_QUEUED` or
  `SHOP_ORDER_GRANT_UNQUEUED`; shipping writes `SHOP_ORDER_SHIPPED` and DMs the maker. The grant
  CSV is exactly what Embassy's `buildGrantCsv` makes. The shop routes keep the line: setting
  `separate_queue`, giving an item the `passport` or `id` category (any case), changing the
  category of an item on the Embassy side, or a category rename that names or touches such items
  is `403 forbidden`;
  refund is superadmin only and cancels a linked passport order. Fulfilment (1.1): `fulfilled_by`
  is the staff member Embassy stored in `fulfilledById`, `fulfilment_method` is `shipped` or `grant`,
  `proof_url` is stored on the order, and `POST /grants/export` with `ids` exports only those
  pending grant orders. Fulfilling, bulk or single, queues the same "order fulfilled" Slack DM the
  old admin page did and writes `SHOP_ORDER_FULFILLED` to the audit log.
- Shop items: `stock: null` is unlimited; `max_per_order` maps to `maxPerUser`; `cost_cents`,
  `grant_cents`, `sourcing_url`, `sourcing_notes`, `separate_queue` are Embassy extras on the
  item (returned under `extra`). Delete is superadmin only and refused while orders reference
  the item. Categories are free text; renaming is `PATCH /shop/categories/:key` `{label}` with
  `dry_run`.
- Budget writes: superadmin only (all of them).
- Activity: superadmin only.

## journals

In-house review of journal-only ships (Hackatime waived). Only declared when
`FEATURE_JOURNAL_REVIEW=true`.

- `GET /journals?tab=to_review|decided&limit=&cursor=` -> list of `{ submission_id, title, status, created_at, reviewed_at, journal_hours, approved_hours, decision, credits_awarded, unified: {record_id, error}|null, maker: person, project: {id, title, flagged}, teammates, waiting_hours }`.
- `GET /journals/:submission_id` -> `{ journal: {...summary, markdown, url, entries: [ {title, content, entry_date, image_urls, captured_seconds} ]} }`.
- `POST /journals/:submission_id/decision` `{ decision: "approve"|"changes"|"reject", approved_hours?, hours_reasoning?, technical_features?, deflation_reason?, note_to_maker?, teammate_hours?: {submission_id: hours}, valid_zine?: boolean }` -> `{ submission, unified_error: string|null }`. Approval awards stamps, DMs the maker and pushes to Unified; a second decision is `409 conflict`.

## passports

Not declared and not forwarded by Thesis: passports, passport batches and Hack Club ID orders are
run in Embassy's own admin only. The routes below are kept as a description of Embassy's tools,
not as part of what Thesis may call.

Passport orders are org-scoped: an admin sees only orgs they belong to; superadmin sees all.

- `GET /passports?state=&ysws=&q=&limit=&cursor=` -> list of `{ id, state, status, org: {id, name}, ysws: {id, name}, created_at, recipient: {pii?} }`. Recipient name and email only with `pii=1`.
- `GET /passports/:id` -> `{ passport: {...summary, note, timeline: [ {state, at} ], shipments: [ {id, carrier, tracking_number, status, shipped_at, delivered_at} ], events: [ {type, previous_state, new_state, actor_type, description, at} ], tracking_url?: (superadmin only)} }`.
- `PATCH /passports/:id` `{ note?, recipient_name? (superadmin), recipient_email? (superadmin) }`.
- `POST /passports/:id/state` `{ state, status, reason? }`. States `awaiting_recipient_details`, `recipient_details_received`, `drafting`, `draft_ready`, `sent_to_hq`, `received_from_hq`, `shipping`, `delivered`, `cancelled`, `error`; moves are one step forward, or to `cancelled` (superadmin) / `error`; an illegal move is `409 conflict`. Shipping and delivered send the recipient an email.
- `POST /passports/:id/shipments` `{ carrier, tracking_number, note? }`.
- `POST /passports` `{ org_id, recipient_name, recipient_email, note? }` (issues a passport; superadmin, since it takes a name and email).
- Batches: `GET /passport_batches`, `POST /passport_batches` `{ order_ids, name? }`, `DELETE /passport_batches/:id`, `POST /passport_batches/:id/state` `{ state }`, `GET /passport_batches/:id/emails` (superadmin, `pii=1`) -> `{csv}`.

## organizers

- `GET /organizers?q=` -> list of `{ user: person, org: {id, name, slug}, org_role: "owner"|"organizer" }`.
- `POST /organizers` `{ user_email, org_name, org_slug, description? }` (superadmin, because it is addressed by email).
- `GET /yswses` / `GET /yswses/:id` -> `{ id, name, slug, active, org, orders, organizers }`. Never API key hashes or prefixes.

## raffle

- `GET /raffle` -> `{ draft: {id, entries: [ {display_name, tickets} ], total_tickets, winner: {display_name, tickets, winning_ticket}}|null, published: [...] }`.
- `POST /raffle/draw`, `POST /raffle/:id/publish`, `DELETE /raffle/:id` (discard, superadmin).

## home

- `GET /home` -> `{ banners: [ {id, title, body, tone: "info"|"success"|"warning"|"error", link_url, link_label, active} ], pinned_projects: [ {id, title} ] }`.
- `POST /home/banners`, `PATCH /home/banners/:id`, `DELETE /home/banners/:id`, `PUT /projects/:id/pinned` `{pinned}`.

## messaging

Only declared when Slack outreach is configured. Every send is a real Slack message and cannot
be undone; Thesis asks the person to confirm before calling a sending route.

- `GET /messaging` -> `{ enabled, outreach: {eligible, queued, failed, latest_run}, campaigns: [ {id, name, status, segments, counts} ], recent_dms: [...], recent_posts: [...] }`.
- Outreach: `POST /messaging/outreach/queue`, `/run`, `/requeue`, `/cancel`, `/test`.
- Campaigns: `POST /messaging/campaigns` `{name, message, segments, blocks?}`, `PATCH /messaging/campaigns/:id`, `POST /messaging/campaigns/:id/send|cancel|resume`, `POST /messaging/campaigns/run`, `DELETE /messaging/campaigns/:id` (draft only). Segments `all`, `never_started`, `project_no_journal`, `journaling_no_ship`, `shipped`, `rejected`, `lapsed`.
- `POST /messaging/dm` `{slack_id, message}`; `POST /messaging/channel_post` `{channel_id, message}`; channel invites `POST /messaging/channel_invites/queue|run`, `PUT|DELETE /messaging/channel_invites/ignore/:slack_id`.

## operations

- `GET /operations` -> `{ unified: {pending, errors, last_push_at}, email: {pending, failed, sent_today}, ari_hit_rate: {recent, all_time}, problems: [ {id, kind, title, detail, at} ] }`.
- `POST /operations/unified_push` `{cursor?}` -> `{pushed, failed, next_cursor}`; `POST /operations/email_queue`; `POST /operations/airtable_sync`.
- Zine bonus lives in `settings` (`zine_bonus_enabled`).

## sessions

`POST /sessions/revoke_all` `{confirmation: "i am sure about this action"}` (superadmin, and only
for the address Embassy allows in `MASS_SIGNOUT_ALLOWED_EMAIL`).
