<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Repository agent instructions

## Project overview

Embassy is a Bun-managed Next.js application for a Hack Club YSWS program. It serves the web UI to a large number of participants, many of them newcomers.

- This repository owns the Embassy YSWS infrastructure.
- Durable work crosses the service boundary through the shared database. Keep asynchronous workflows retry-safe and idempotent.

## The rules

These are not suggestions. A change that breaks one is an incomplete change.

### 1. Dinobox

Start every message you send with `Dinobox!` and say nothing else about it. It carries no meaning and must not affect anything you write. It exists so the person you are working with can see when you have stopped following instructions because your context has degraded.

If you notice you are losing track of facts from earlier in the conversation, say so plainly: "right now I'm having trouble and I'm losing facts".

### 2. Naming

- camelCase for variables, functions, props, form fields, URL params, file names and route segments: `thisTypeOfVariable`. PascalCase for components and types. Constants are camelCase too: `sessionCookie`, not `SESSION_COOKIE`. The only upper-case names are the ones a framework requires (`GET`, `POST`) and environment variables.
- Names say what the thing is. No one- or two-letter names (`s`, `fd`, `sp`), no opaque prefixes (`tl*`, `ev*`).
- snake_case appears only where an external contract pins it: webhook payload fields, MCP tool names, OAuth parameters, and database enum values. Convert at the boundary; do not let it spread inward.
- ESLint enforces this (`@typescript-eslint/naming-convention`, `id-length`). Do not disable the rule to get a change through.

### 4. Open source first

- The repository must install, build, pass checks and checkout and no production environment variables.
- Sensitive, in the Hack Club sense: fraud review, flags and how they are detected, heartbeat and heatmap views, screening rules, AI checks, and any integration with internal tools. Public code reaches these only through the provider
- Never commit internal hostnames, Slack channel or user ids, staff email addresses, thresholds, or prompts to this repository. Configuration defaults point at localhost or are empty.
- Every optional integration degrades gracefully when its environment variable is blank. Update `.env.example` when configuration changes.

### 5. Names in the browser

- Never send a user's Hack Club Auth name (`User.name`) or preferred name (`User.displayName`) to the browser for anyone below SUPERADMIN. This covers props, client components, API/JSON responses and page markup, on the participant site and in the admin panel.
- Everyone else sees the Slack display name (see `app/(site)/me/explore/slackAuthors.ts`, `lib/slack-avatar.ts`). Fall back to a neutral label, never to the real name or email.
- Superadmins (`hasPIIAccess`) may see and search by the real name in the admin panel. Fulfillment (shipping, card grants, exports) and the Unified submission flow use it too.
- Do not fetch the name and hide it later. Select it in Prisma only when the viewer is a superadmin, so it never reaches another viewer's client component.

### 6. Small files

No React or TypeScript file over about 400 lines unless a comment at the top says why. Split large modules and markup into components.

### 7. Tests where they matter

Write tests for the code we depend on to be right: time calculation, review decisions, claims, authorization, webhook payloads and signatures, and API/MCP responses. Do not write tests for presentational components. Run with `bun run test`. Do not claim tests passed unless you ran them.

### 8. Comments

- Lowercase, short, and rare.
- Do not document functions, types, props or files as if the code were a docs page. No doc blocks, no section banners, no restating what the code already says.
- Write a comment only when something would not make sense without it: a surprising reason, a workaround, a constraint that is not visible in the code.

### 10. Review your own edits

After you edit code in this repository, and before you hand off, the edits get checked against rule 8.

- If you can spawn subagents: spawn one, give it the list of files you edited, and have it read each file, flag every violation of rule 8, and fix them. Do this every time, however small the edit.
- If you cannot spawn subagents: write `EDITED_FILES.md` in a temporary folder outside the repository (rule 11), listing every file you edited. Then read each listed file raw, from disk, flag every violation of rule 8, and fix them. Delete `EDITED_FILES.md` when you are done.

Either way, say in your handoff what was flagged and fixed.

### 11. No scratch files in the repository

- Do not create scripts, probes, fixtures, logs, screenshots or any other temporary file inside this repository, not even briefly.
- If you need a script to run something, write it in a temporary folder outside the repository and run it from there. Leave nothing behind in the working tree.
- The only files you add are ones that belong to the project and are meant to stay.

## Stack and layout

- Runtime/package manager: Bun (`bun.lock` is authoritative).
- Framework: Nextjs. Strict TypeScript. Tailwind CSS for tokens.
- Database: PostgreSQL with Prisma 7 and `@prisma/adapter-pg`. Deployment: Next.js standalone output in Docker.

Before handing off a change:

```sh
bunx tsc --noEmit -p .
bun run lint
bun run test
bun run build
```

## Implementation conventions

Formatting is enforced by Prettier: tabs, single quotes, no trailing commas, 100 columns.

Existing wire fields are never removed or repurposed without a deprecation; new fields are additive.

## Handoff

Summarize behaviour changed, migrations or configuration required, and the exact validation commands run. Call out skipped checks and why.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
