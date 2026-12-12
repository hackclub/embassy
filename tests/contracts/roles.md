# Roles in Thesis

Three roles. Everything a person can see or do in Thesis, and everything Thesis asks a program's
admin API to do for them, follows from these.

| Role | Who | Scope | Can |
| --- | --- | --- | --- |
| `superadmin` | the addresses in `CUSTOMS_OWNER_EMAIL` (comma-separated, lower-cased). No default in code; dev sets it in `.env` | every workspace, every program | everything, including reviewing any stage, and the only role that sees personal data (real names, emails, addresses) |
| `admin` | a workspace member with `admin: true`, or the workspace's own address | its own workspace only | everything inside it: program settings, members, every review stage, every admin module the program declares. Never personal data |
| `reviewer` | a workspace member with stage grants on a program | the programs they hold grants on | claim and decide the stages they hold (`t1`, `t2`, `t3`; any combination), read the ships and evidence those stages need. Nothing in the admin modules |

One Thesis workspace per program (Embassy, TTY). A person can be a member of several workspaces
(a reviewer on both programs).

## Mapping onto today's tables

Today: `workspaces` (one has `owner: true`), `invites` (an address that owns a workspace),
`members` (`email` unique across all workspaces, `admin` flag), `grants` (member x program,
`permissions` from `review override findings settings budget`, optional `tracks`), `sessions`
(token hash, `workspace_id`, `member_id`, `email`). The owner workspace may list and remove
other workspaces but never open them.

Target:

- **Superadmin is an identity, not a workspace.** `Sessions.resolve` returns
  `{:ok, workspace, member, role}`. A session whose email is a superadmin address resolves to
  role `superadmin` for any workspace: the web app sends the chosen workspace in
  `x-customs-workspace` with the session (allowed only for superadmin sessions; for everyone
  else the workspace still comes from the session alone). The owner workspace stays as the
  superadmin's home and keeps its list/remove powers.
- **Admin** = `member.admin == true`, or no member and the session's address is the
  workspace's invite address (today's `manager?(nil)`). Unchanged.
- **Reviewer stage grants.** Add `t1`, `t2`, `t3` to the grant permission list. A reviewer may
  claim or decide a stage only with that stage's permission on the program (and track). Keep
  `override`, `findings`, `settings`, `budget` as they are; they are finer grants a non-admin
  member may also hold.
- **Multi-workspace members.** Replace the unique index on `members.email` with one on
  `(workspace_id, email)`. Sign-in with an address that is a member of several workspaces opens
  the first and the switcher lists the rest; switching starts a session for that workspace
  (sessions stay one-workspace).
- **Personal data.** `pii` is true only for `superadmin`. Core strips maker `name`/`email` from
  every ship, maker, DM and admin-module response unless the caller is superadmin (Slack display
  name and Slack id stay). Calls to program admin APIs send `x-thesis-pii: 1` only for
  superadmin (see `signing.md`).
- **Internal callers** (MCP server, scheduler) keep `x-customs-workspace` / `x-customs-member`
  and act as the member they name, never as superadmin. Program API calls they cause are sent
  with `x-thesis-role: system` and `x-thesis-pii: 0`.

## Migration (one Ecto migration plus a data step)

1. `grants.permissions`: every grant holding `review` gets `t1` and `t2` added; `review` stays in
   the array for one release so older web builds keep working, and core treats `review` as
   `t1`+`t2` until it is removed in a follow-up migration. `t3` is never granted by migration;
   an admin grants it on purpose.
2. Drop `members_email_index`, create unique `(workspace_id, email)`. `Members.by_email/1` becomes
   `by_email/2` or returns a list; sign-in picks as above.
3. `CUSTOMS_OWNER_EMAIL` gets no default anywhere in the repo (it is the default in several
   places today). Core refuses to boot in production without it, and treats it as a list.
4. Seed: two workspaces, `embassy` and `tty`, each with its program; the superadmin is not a
   member of either and needs no grant.

## What each role sees from a program admin API

| Module action | superadmin | admin | reviewer |
| --- | --- | --- | --- |
| read users, orders, shop, budget, stats | yes, with `pii` | yes, without personal data | no |
| mutate (ban, flag, refund, fulfil, stock, prices, ledger, settings) | yes | yes | no |
| export with personal data (fulfilment, addresses) | yes | no | no |
| review stages | all | all in workspace | granted stages |

## Thesis is the source of truth

Who is superadmin, admin or reviewer is decided in Thesis only. Programs authorize admin API
calls from the claims Thesis signs (`signing.md`) and keep no second admin list that must also
grant access (`admin-api-v1.md`, Authorization):

- the workspace is bound by the signing key (one key per program and workspace);
- `x-thesis-role` is the role: `superadmin` (also the superadmin flag), `admin`, `reviewer`
  or `system`;
- `x-thesis-actor` and `x-thesis-actor-slack-id` name the person for the program's audit log
  and its self-action guards (nobody bans, refunds, adjusts or reviews themselves), never to grant
  access.

Adding or removing an admin or reviewer is done in Thesis and takes effect on the next call. A
program's own role table only gates its own MCP server and pages not yet moved to Thesis.

Programs enforce the personal-data rule themselves too: they only include personal fields when
the signed request says `x-thesis-role: superadmin` and `x-thesis-pii: 1`, and only select them
from their database in that case.
