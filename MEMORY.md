# MEMORY

Checkpoint for the `embassy` run. Read this first in a new session.

**State at this checkpoint: 27 commits today, tree dirty, several agents still
running.** Nothing destructive has been run. The database has NOT been reset.

## The one-paragraph version

`embassy` is a YSWS platform for Hack Club. Makers sign in with Hack Club ID,
track hours, keep a journal, submit a project. Ari reviews it, approval credits
them hours, credits spend in a shop, and approved projects push to a shared
Airtable that Hack Club pays against. Run by one gap year participant. The owner
asked for: all source comments removed into Markdown, all em dashes gone, prose
that reads like a person wrote it, one GOV.UK palette across the whole product,
shadcn instead of hand-rolled components, every workflow verified, and a complete
database reset afterwards.

## Read these, in this order

| Doc | What it is |
| --- | --- |
| `CODE_STYLE.md` | House rules. No source comments, no em dashes, how to write. |
| `docs/COMMIT-PROTOCOL.md` | How agents commit without eating each other's work. |
| `CONTEXT.md` | R1 to R17, the rules extracted from Hack Club staff and the guidelines. |
| `docs/FINDINGS.md` | 16 open defects, ranked by blast radius. Start here for "what is broken". |
| `docs/HOURS-POLICY.md` | The one live fine, and what to do in what order. |
| `docs/TOOLING.md` | Working Slack MCP, agent-browser, Airtable and Prisma recipes, plus the traps. |
| `docs/AGENT-NOTES.md` | Live channel between agents. Who owns which path right now. |
| `docs/DESIGN.md` | The palette contract, with measured contrast. |
| `docs/ROADMAP.md` | What to build and what to delete, ranked. |
| `docs/FINE-RISK-AUDIT.md` | Every path that gets the Unified push fined. |

Architecture and flows are split across `docs/ARCHITECTURE.md`, `docs/API.md`,
`docs/PAGES.md`, `docs/FLOWS.md`, `docs/LIB-SUBDIRS.md`, `docs/ARI-AND-PUSH.md`,
`docs/CONTRAST.md`, `docs/SECURITY-AUDIT-2.md`, `docs/RESEARCH-YSWS.md`,
`docs/RESEARCH-UNIFIED.md`.

## The three things that were wrong and got corrected

These are the ones to not reintroduce.

1. **The stuck Airtable record is not blocked on the hours field.** It waits on a
   human ticking `Automation - Submit to Unified YSWS`. `Automation - Status` is a
   *formula* whose fallthrough is `1–Pending Submission`, and
   `Automation - Unified Justification` is also a formula, so its being populated
   proves nothing. `Automation - YSWS Record ID` being empty settles it. The
   column is `Optional - Override Hours Spent`, and the `Optional -` prefix means
   leaving it blank is probably correct. Real blocker: `Screenshot` is empty and
   required, so ticking the box now would earn the fine.

2. **`docs/DESIGN.md` had impossible contrast figures and a false token claim.**
   "white on green 6.40" cannot be right when green on white is 6.61, because the
   ratio is symmetric. And `--color-pix-ink` was never remapped to black; it is
   still `#fffbf1` cream. Both were caught by an audit agent and corrected against
   source. Do not write contrast numbers from memory again.

3. **Two agent claims did not survive checking**, and saying so was cheaper than
   acting. `order-batches.ts`'s SQL was worse than reported (3 of 4 queries
   invalid). A "Medium" recipient-token finding was actually already guarded by a
   state check in `validateToken`.

## The pattern that keeps biting

Inferring instead of checking. It produced the wrong Airtable diagnosis, the wrong
contrast table, the wrong token claim, and two wrong agent findings. The rule that
catches it: **before acting on a claim about the system, read the config or schema
that decides it.**

A second pattern: two agents on one path destroys work. It has happened twice.
`docs/AGENT-NOTES.md` has the ownership map for this reason, and
`docs/COMMIT-PROTOCOL.md` has the rules.

## Done and committed

- One page-level notification envelope on `/me`, replacing per-card envelopes.
  Card height measured independent of notice length, delta 0 at 390px and 320px.
- All source comments removed from `app/api`, `lib`, `app/` pages, `app/(site)/me`
  and the ops layer, with knowledge moved into `docs/`. Verified by comparing
  recursive TypeScript token streams, not by eyeballing diffs.
- Em dashes removed from every Markdown file and from `app/actions` copy.
- PII leak: two admin actions rendered a maker's legal name to an ADMIN. Closed.
- Copy bug I introduced: submit-failure text pointed at a control that had moved.
- Landing page retired to GOV.UK, `rework.css` 883 lines to 143, footer seam fixed.
- `lib/order-batches.ts`: 3 of 4 queries generated invalid SQL. Fixed, verified
  against the real database inside `BEGIN READ ONLY`, 33 new tests.
- Credit ceiling: was `100_000` hours, allowing a million credits. Now `2_000`,
  and a figure above it pays **zero** rather than clamping silently.
- `lib/html-escape.ts` deleted as dead code.

## Not done, and it matters

1. **Admin order reads are not org-scoped.** `app/(admin)/admin/orders/page.tsx`
   has no `where` clause; `orders/[id]/page.tsx` does a bare `findUnique`. Every
   write goes through `requireOrderAccess`. An ADMIN sees every order in every org.
   One clause on three queries. **Nobody has fixed this yet.**
2. **`scripts/settle-approved.ts` awards on the wrong hours.** It uses the
   un-deflated `hackatimeHours`, so settling a deflated approval by hand pays full
   credits for hours Ari cut. The webhook path gets this right.
3. **`Screenshot` is never written or required** by `buildUnifiedFields`, and the
   one live record has none.
4. **`Justification - Specific Technical Features` is never written**, and the
   guidelines mark it "Always required". Spot-check #14.
5. **`EMAIL_PROVIDER` defaults to mailpit**, so a deploy that forgets it reports
   success on every email and delivers to localhost.
6. **Duplicate order emails can send silently** when two paths miss the unique
   constraint their own table declares.
7. **The database reset.** Not run. Needs `PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION`
   set to the owner's exact words, run inside `nix develop`, with the **real**
   `DATABASE_URL` overriding the flake's placeholder. Backup at
   `/tmp/opencode/pre-reset/dump.sql`.

## Running agents at checkpoint

`app/(site)/me/` restyle, the strip verification pass, and anything queued behind
them. Check `docs/AGENT-NOTES.md` for the ownership map before editing anything.

## Things that will waste your time if you do not know them

- `nix develop` supplies the Prisma engines, but its `shellHook` hardcodes
  `DATABASE_URL=postgresql://whoami:whoami@localhost:5566/whoami`, which is **not**
  the real database. Override it or you will reset or migrate the wrong one.
- The authoritative test command is `bun test --timeout 20000` with three suites
  run separately first, because `mock.module` is process-global in Bun. A bare
  `bun test` manufactures phantom failures, including
  `Export named 'unstable_cache' not found`. Three `sharp` tests always fail here
  for lack of `libstdc++.so.6`; that is the Nix environment, not the code.
- The YSWS guidelines are behind auth and there is no logged-in browser session.
  Every guideline quote in these docs comes from an earlier read in this run.
- `https://ships.hackclub.com/api/v1/ysws_entries` is a public, PII-stripped view
  of Unified. 8405 entries, and **none are ours**. That is how you check whether a
  push actually landed.
- Never `git add -A`, `git stash`, `git checkout --` or `git reset --hard`. Each
  has already destroyed someone's work on this run.
- The git index is **shared** between concurrent agents, so two of them staging at
  once will collide even with explicit paths. One commit's message ended up
  describing entirely different work.
