# Admin MCP design

## Purpose

Give admins an authenticated Model Context Protocol surface over the data and
actions they already use in the admin console: project review and payout
status, build logs, credits, passport orders, shop items and shop orders. The
only mutations in this version are shop-item administration.

The MCP is admin-only. Participants and organizers cannot connect.

## Transport and runtime

- Endpoint: `POST /api/mcp`, Next.js App Router route handler, Node runtime.
- Uses `@modelcontextprotocol/server` v2 `createMcpHandler` in its default
  stateless posture. A fresh `McpServer` is built per request.
- `GET` and `DELETE` answer 405, because the stateless posture has no
  standalone SSE stream or session to terminate.
- `lib/mcp/server.ts` registers the read and write tool groups.
- `/api/mcp` is public to the cookie middleware in `proxy.ts`; the route
  authenticates every request itself.

## Authentication

Personal access tokens, not OAuth and not the existing YSWS API keys.

- Format: `mcp_` followed by 32 random bytes encoded as hex.
- Stored: argon2 hash using the same parameters as `lib/org.ts`, plus a unique
  lookup prefix and a last-four display value.
- Scopes: `admin:read` and `admin:write`. New tokens default to read-only.
- Expiry: chosen at mint time, between 7 and 365 days.
- Revocation: `revokedAt`. `lastUsedAt` is written at most once every five
  minutes.

Every request:

1. Reads `Authorization: Bearer mcp_...`.
2. Looks the token up by prefix, verifies the hash.
3. Rejects revoked or expired tokens and updates `lastUsedAt`.
4. Loads the user and their current database role.
5. Requires `ADMIN` or higher.
6. Applies a per-token rate limit: 120 requests/minute overall, 60/minute for
   writes.

Role is re-read on every request, so revoking an admin's role immediately
removes their token's authority. A 401 response carries
`WWW-Authenticate: Bearer realm="embassy-mcp"`.

## Token management

`/admin/mcp`, guarded by `requireAdminPage`.

- Mint a token with a name, read or read+write, and an expiry.
- The plaintext is shown once, immediately after creation.
- Revoke a token.
- Admins see their own tokens. Superadmins see all tokens.
- Minting and revocation are written to `AuditLog` under entity type
  `McpToken`, actor type `ADMIN`.

## Tool surface

Read tools require `admin:read`:

| Tool | Purpose |
| --- | --- |
| `whoami` | Token owner, role, scopes, expiry |
| `list_users` / `get_user` | Users, role, balance, linked accounts, project and order counts |
| `list_projects` / `get_project` | Projects, members, review state, credits, counts |
| `list_journals` / `get_journal` | Build-log entries and full content |
| `list_submissions` / `get_submission` | Review queue, Ari phase, decision, fraud, unified handoff |
| `list_credit_transactions` | Credits earned, spent, adjusted and refunded |
| `list_passport_orders` / `get_passport_order` | Order state, events, shipments |
| `list_shop_items` | Catalogue, including inactive items |
| `list_shop_orders` | Orders, status and credits spent |
| `get_shop_order` | One order with its ledger entries, linked passport orders and whether it can be refunded |

Write tools require `admin:write` and role `ADMIN`:

| Tool | Notes |
| --- | --- |
| `create_shop_item` | Name, description, image, price, category, stock, per-user limit, visibility |
| `update_shop_item` | Partial update of the same fields |
| `set_shop_item_active` | Hide or show an item |
| `set_shop_item_pinned` | Pin an item to the top of the shop or unpin it |
| `delete_shop_item` | Superadmin only; refuses when any order references the item |
| `refund_shop_order` | Superadmin only; cancels a pending order through the same service as the fulfillment page |

`payout` is not a stored concept. The tools expose it as the reviewer fields
`ariApprovedHours` and `creditsAwarded`, the user's `creditsBalance`, and the
`CreditTransaction` ledger.

## Privacy

The MCP never returns:

- addresses, birthdates, phone numbers, emergency contacts, or passport
  recipient names and emails;
- encrypted Hackatime tokens, API keys, session tokens, or token hashes;
- free-text notes entered by makers on shop orders.

Legal names are returned only when the caller is a `SUPERADMIN`, matching
`hasPIIAccess`. Admins see `displayName` and email, matching the users page.

## Shared shop logic

Validation and mutation move into `lib/services/shop-admin.service.ts`:

- `createShopItem`, `updateShopItem`, `setShopItemActive`, `deleteShopItem`.
- The existing `itemSchema` moves there unchanged.
- Audit writes stay with the mutation.
- `app/actions/shop.ts` becomes a thin wrapper that calls the service and
  revalidates `/admin/shop` and `/me/shop`.
- MCP write tools call the same service.

This prevents the panel and the MCP from drifting apart on price, stock, or
delete rules.

## Output conventions

- Dates are ISO 8601 strings.
- Lists accept `limit` (1–100, default 20) and `offset` (default 0), and return
  `{ items, total, hasMore }`.
- Lists that can be long return excerpts, not full text. Full content is
  available from the single-record tool.
- Every tool returns `structuredContent` matching its declared output schema,
  plus a JSON text block for clients that do not read structured content.
- Expected failures throw a short message. No stack traces or SQL details.

## Data model

```prisma
model McpToken {
  id           String    @id @default(cuid())
  userId       String
  name         String
  tokenHash    String
  tokenPrefix  String    @unique
  tokenDisplay String
  scopes       String[]  @default(["admin:read"])
  expiresAt    DateTime?
  lastUsedAt   DateTime?
  revokedAt    DateTime?
  createdAt    DateTime  @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([tokenPrefix])
}
```

One migration, `add_mcp_tokens`, creates the table and its indexes.

## Files

- `prisma/schema.prisma`, `prisma/migrations/…_add_mcp_tokens/`
- `lib/mcp/tokens.ts`, `lib/mcp/auth.ts`, `lib/mcp/server.ts`
- `lib/mcp/read-tools.ts`, `lib/mcp/write-tools.ts`, `lib/mcp/shared.ts`
- `lib/services/shop-admin.service.ts`
- `app/api/mcp/route.ts`
- `app/(admin)/admin/mcp/page.tsx`, `McpTokenPanel.tsx`, `actions.ts`
- `app/actions/shop.ts` (refactor)
- `proxy.ts`, `app/(admin)/admin-nav.tsx`, `README.md`

## Testing

- Token creation, verification, expiry, revocation, scope and role checks.
- Shop admin service: validation, price update, delete blocked by orders,
  superadmin-only delete, audit fields.
- Tool authorization: non-admin rejected, read token cannot write, write token
  can, superadmin-only delete.
- Route: missing, malformed, revoked and non-admin tokens get 401/403; a valid
  token reaches the handler.
- Output redaction: no address or recipient email in serialized results.

## Out of scope

- OAuth 2.1 or dynamic client registration.
- Participant-facing tools.
- Refunds, fulfilment, review decisions, role changes, or credit adjustments
  over MCP.
- A public/self-hosted stdio server.

## Validation

`bun run check`, `bun run lint`, `bun test src`, `bun run build`, and
`bunx prisma migrate deploy` on a database with the new migration.
