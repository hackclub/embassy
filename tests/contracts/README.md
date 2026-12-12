# Contracts

The wire contracts between Thesis and the programs it serves (Embassy, TTY, later others). Thesis,
Embassy and TTY each test against the fixtures here; a contract change lands here first, then in
the three repos.

| File | What it fixes |
| --- | --- |
| `review-v2.md` | ship ingest, webhooks and status. v1 (Ari wire format) frozen; v2 adds stage events (`t1.decided`, `fraud.sent`, `fraud.scored`, `t2.decided`, `t3.decided`), claims, `ship.withdrawn`, permanent rejection, `payload_version`, per-ship `sequence`, full `status?v=2` |
| `admin-api-v1.md` | the program admin API each program exposes and Thesis calls: errors, pagination, idempotency, money, people and personal data, capabilities, the common modules and TTY's modules |
| `admin-api-v1-embassy.md` | Embassy-only modules (journals, passports, organizers, raffle, home, messaging, operations, sessions) and Embassy's currency, ledger and ban rules |
| `signing.md` | how Thesis signs admin API requests (HMAC-SHA256, timestamp, nonce, actor, role, personal-data flag, key ids for rotation) |
| `roles.md` | superadmin, admin, reviewer (T1/T2/T3) in Thesis, mapped onto workspaces, members and grants, with the migration |
| `schemas/` | JSON Schemas for every shape the fixtures use |
| `fixtures/review/` | v1 and v2 webhook bodies and status answers |
| `fixtures/admin-api/` | admin API responses (capabilities for both programs, users with and without personal data, ledger, shop, orders, overview, errors) |
| `fixtures/signing/admin-api-v1.json` | signing test vectors: request, expected message, expected signature |
| `validate.mjs` | dependency-free validator and signer (Node 20+ or Bun) |

## Using it in tests

```sh
node docs/contracts/validate.mjs --all            # every fixture against its schema, every signing vector
node docs/contracts/validate.mjs review-webhook-v2 body.json
node docs/contracts/validate.mjs 'admin-api-v1#/$defs/userDetail' - < body.json
```

From TypeScript (Embassy with Bun, TTY with Node):

```ts
import { validate, sign, verify, signingMessage, canonicalQuery } from './contracts/validate.mjs';
expect(validate('review-webhook-v2', payload)).toEqual([]);
```

Embassy and TTY copy `docs/contracts/` into their tests (keep the copy byte-identical; note the
Thesis commit it came from in the copy's README). Thesis's Elixir tests read the JSON fixtures
directly for decoding and payload tests, check the signer against
`fixtures/signing/admin-api-v1.json`, and may shell out to `node validate.mjs <schema> <file>`
to check bodies core produces.

Each fixture is `{ "schema": "<schema>[#/$defs/<shape>]", "description", "request"?, "body" }`.

## Changing a contract

- Additive changes (a new optional key, a new event, a new module or action) keep the version:
  update the markdown, the schema and a fixture, run `node validate.mjs --all`.
- Anything that removes, renames or changes the meaning of a field needs a new version that is
  served alongside the old one until every program has moved.
- Personal data stays out of every shape unless the shape is explicitly superadmin-only.
