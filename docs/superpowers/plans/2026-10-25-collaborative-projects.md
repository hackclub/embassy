# Collaborative Projects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a project have one owner plus up to four collaborators. Every member links their own Hackatime, journals against the shared project, and gets their own per-member submission, so each is reviewed and paid in full for their own hours. Zero-work collaborators block the whole team from shipping.

**Architecture:** A `ProjectMember` join table pins the owner and collaborators. Invites use an owner-generated code redeemed at `/join/{code}`. Reusing the existing per-user `Submission` (which already carries its own `userId`, Hackatime source, ARI fields, and `creditsAwarded`) keeps accounting, settlement, and fraud checks per person with no new submission columns. A deadweight gate runs before any member ships to enforce the guideline that a contributor with no evidence sinks the team.

**Tech Stack:** Next.js 16.4.2 App Router, Bun, Prisma 7 with `@prisma/adapter-pg`, zod 4.

**Spec:** `docs/superpowers/specs/2026-10-25-collaborative-projects-design.md`

## Global Constraints

- YSWS rule: collaboration never splits or reduces any payout. Every member is paid in full from their own reviewed hours.
- YSWS rule: everyone tracks their own time. There is no shared time pool.
- YSWS rule: zero-work collaborators are fraud and block the whole team, not just themselves.
- Team size cap: owner + 4 collaborators (`MAX_PROJECT_MEMBERS = 5`).
- `Project.userId` stays the immutable owner and stays back-compatible. Existing projects are backfilled to a single owner member.
- Scheme additions are additive: only a new `ProjectMember` model and nullable `Project.inviteCode` / `inviteCodeRotatedAt` fields.
- Every project-write server action authorizes by membership, never by `userId === owner` alone. Owner-only: invite, rotate, remove members, delete.
- No new secrets. Invite codes hashed at rest, plaintext shown only to the owner.
- Style follows the surrounding code: 2-space indent, tabs via Prettier config; enforce `bunx prettier --write`.
- Comments only where something would not make sense without one (rule 8). No doc banners.
- Files stay under about 400 lines.
- The repo defines no `bun run check`; type-check with `bunx tsc --noEmit`.

---

### Task 1: Schema, migration, backfill, constants

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_project_members/migration.sql` (generated) plus a data backfill
- Modify: `prisma/seed.ts` (only if it creates projects, to also create members)
- Modify: `lib/constants.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: enum `ProjectMemberRole`; model `ProjectMember`; `Project.members`, `Project.inviteCode`, `Project.inviteCodeRotatedAt`; `User.memberProjects`; constant `MAX_PROJECT_MEMBERS`.

- [ ] **Step 1: Add the model and fields**

In `prisma/schema.prisma`:

```prisma
enum ProjectMemberRole {
  OWNER
  COLLABORATOR
}

model ProjectMember {
  id        String             @id @default(cuid())
  projectId String
  userId    String
  role      ProjectMemberRole  @default(COLLABORATOR)
  joinedAt  DateTime           @default(now())

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([projectId, userId])
  @@index([projectId])
  @@index([userId])
}
```

On `Project`, add:

```prisma
  members ProjectMember[]
  inviteCode String?      @unique
  inviteCodeRotatedAt DateTime?
```

On `User`, add:

```prisma
  memberProjects ProjectMember[]
```

- [ ] **Step 2: Generate the migration, client, and backfill**

```bash
cd /home/cloudglides/embassy
bunx prisma migrate dev --name project_members
bunx prisma generate
```

Add a one-time backfill so existing projects get their owner as a single member.
Append to the migration SQL (idempotent):

```sql
INSERT INTO "ProjectMember" ("id", "projectId", "userId", "role", "joinedAt")
SELECT md5(random()::text || clock_timestamp()::text), p.id, p."userId", 'OWNER', now()
FROM "Project" p
WHERE NOT EXISTS (
  SELECT 1 FROM "ProjectMember" m WHERE m."projectId" = p.id AND m."role" = 'OWNER'
);
```

- [ ] **Step 3: Add the two constants**

In `lib/constants.ts`:

```ts
export const MAX_PROJECT_MEMBERS = 5 as const;
export const MAX_COLLABORATORS_PER_PROJECT = MAX_PROJECT_MEMBERS - 1 as const;
```

- [ ] **Step 4: Verify**

```bash
bunx tsc --noEmit
```

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations lib/constants.ts
git commit -m "feat(schema): add project members for collaborative projects"
```

---

### Task 2: Membership service and authorization core

**Files:**
- Create: `lib/membership.ts`
- Test: `lib/membership.test.ts`

**Interfaces:**
- Consumes: `prisma`.
- Produces:
  - `projectMemberCount(projectId: string): Promise<number>`
  - `isProjectMember(projectId: string, userId: string): Promise<boolean>`
  - `isProjectOwner(projectId: string, userId: string): Promise<boolean>`
  - `requireProjectMember(projectId: string, userId: string): Promise<ProjectMember>`
  - `requireProjectOwner(projectId: string, userId: string): Promise<ProjectMember>`
  - `assertRosterShippingReady(tx, projectId: string): Promise<void>`

- [ ] **Step 1: Write the failing test**

`lib/membership.test.ts` mocks `@/lib/prisma` and asserts: member count, owner vs
collaborator detection, `require*` throwing for non-members, and the deadweight gate
passing a member with claims + journal when all members have evidence and throwing
naming the member who lacks it.

- [ ] **Step 2: Run the test to verify it fails**

```bash
bun test lib/membership.test.ts
```

Expected: FAIL resolving `@/lib/membership`.

- [ ] **Step 3: Write the module**

`lib/membership.ts`: thin wrappers over `prisma.projectMember`. The deadweight gate
`assertRosterShippingReady` loads the roster, then counts evidence per member by
querying `projectHackatimeClaim` and `journalEntry` directly on `(userId, projectId)` —
no new relations required. A member with zero tracked time or zero journal entries
fails the gate.

```ts
import { prisma } from "@/lib/prisma";
import { MAX_PROJECT_MEMBERS } from "@/lib/constants";
import type { Prisma } from "@/generated/prisma/client";

export class ProjectMembershipError extends Error {}

export async function projectMemberCount(projectId: string): Promise<number> {
  return prisma.projectMember.count({ where: { projectId } });
}

export async function isProjectMember(
  projectId: string,
  userId: string,
): Promise<boolean> {
  return (
    (await prisma.projectMember.count({ where: { projectId, userId } })) > 0
  );
}

export async function isProjectOwner(
  projectId: string,
  userId: string,
): Promise<boolean> {
  return (
    (await prisma.projectMember.count({
      where: { projectId, userId, role: "OWNER" },
    })) > 0
  );
}

export async function requireProjectMember(
  projectId: string,
  userId: string,
): Promise<Prisma.ProjectMember> {
  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });
  if (!member) throw new ProjectMembershipError("You are not a member of this project.");
  return member;
}

export async function requireProjectOwner(
  projectId: string,
  userId: string,
): Promise<Prisma.ProjectMember> {
  const member = await requireProjectMember(projectId, userId);
  if (member.role !== "OWNER")
    throw new ProjectMembershipError("Only the project owner can do that.");
  return member;
}

async function memberHasEvidence(
  tx: Prisma.TransactionClient,
  projectId: string,
  userId: string,
): Promise<boolean> {
  const claims = await tx.projectHackatimeClaim.count({ where: { projectId, userId } });
  const journal = await tx.journalEntry.count({ where: { projectId, userId } });
  return claims > 0 && journal > 0;
}

export async function assertRosterShippingReady(
  tx: Prisma.TransactionClient,
  projectId: string,
): Promise<void> {
  const members = await tx.projectMember.findMany({
    where: { projectId },
    include: { user: { select: { name: true, displayName: true } } },
  });
  const missing: string[] = [];
  for (const member of members) {
    if (!(await memberHasEvidence(tx, projectId, member.userId))) {
      missing.push(member.user.displayName ?? member.user.name ?? "an unnamed member");
    }
  }
  if (missing.length > 0) {
    throw new ProjectMembershipError(
      `${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} no tracked time or journal on this project yet. Ask them to ship before submitting as a team.`,
    );
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
bun test lib/membership.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add lib/membership.ts lib/membership.test.ts
git commit -m "feat(projects): add membership and roster-ready gate"
```

---

### Task 3: Invite, join, leave, remove, rotate actions

**Files:**
- Create: `app/actions/project-members.ts`
- Test: `app/actions/project-members.test.ts`
- Create: `app/join/[code]/page.tsx`

**Interfaces:**
- Consumes: `prisma`, `requireProjectOwner`, `requireProjectMember`, `projectMemberCount`, `MAX_PROJECT_MEMBERS`, `auditLog`.
- Produces:
  - `createInviteAction(projectId)`: owner-only; sets a fresh opaque `inviteCode` + `inviteCodeRotatedAt`; returns the code and `/join/{code}` link.
  - `rotateInviteAction(projectId)`: owner-only; regenerates the code.
  - `joinProjectAction(code)`: signed-in maker redeems; idempotent; enforces the cap; inserts `COLLABORATOR`.
  - `leaveProjectAction(projectId)`: a collaborator deletes their own row; owner cannot leave through this path.
  - `removeMemberAction(projectId, memberUserId)`: owner-only; blocked when the member has a `SUBMITTED` submission.
  - `GET /join/{code}`: server page that validates the code, shows the project title, and calls `joinProjectAction`.

- [ ] **Step 1: Write the failing test**

`app/actions/project-members.test.ts` (mock `@/lib/prisma`, `@/lib/org`, `@/lib/audit`):
join success, idempotent re-join, join at/over the cap rejected, rotate invalidates
the old code, remove blocked for a `SUBMITTED` member, and a non-owner cannot invite or
remove.

- [ ] **Step 2: Run the test to verify it fails**

```bash
bun test app/actions/project-members.test.ts
```

- [ ] **Step 3: Write the actions**

Invite codes are opaque. Store `sha256(code)` in `inviteCode`, keep the plaintext only
in the owner-facing response, and compare by hashing at redemption —
`inviteCodeHash` is a nullable, `@unique` field. `joinProjectAction` runs in a
transaction: lock the project `FOR UPDATE`, re-check the cap (`projectMemberCount`),
insert with `skipDuplicates` semantics via `upsert`, then `revalidatePath("/me")` and
redirect the redeemer to the project. Every mutating action writes an `AuditLog` with
the actor.

- [ ] **Step 4: Write the join page**

`app/join/[code]/page.tsx` (Node runtime): renders an empty state while checking the
hash against `inviteCodeHash`; if valid it shows the project title and a Join button
that posts to `joinProjectAction`. Unknown or expired code shows a "link not found"
state without revealing details.

- [ ] **Step 5: Run the tests to verify they pass**

```bash
bun test app/actions/project-members.test.ts
```

- [ ] **Step 6: Check route conventions**

Run the API-auth coverage test and reconcile any new route with `KNOWN_PUBLIC`:

```bash
bun test tests/api-auth-coverage.test.ts
```

- [ ] **Step 7: Commit**

```bash
git add app/actions/project-members.ts app/actions/project-members.test.ts app/join lib/constants.ts
git commit -m "feat(projects): add invite, join, leave, and remove member flows"
```

---

### Task 4: Membership-aware maker list, project access, and collaborator UI

**Files:**
- Modify: `app/(site)/me/page.tsx`
- Modify: `app/(site)/me/projectData.ts`
- Modify: `app/(site)/me/ProjectCard.tsx`
- Modify: `app/(site)/me/ProjectForm.tsx`
- Modify: `app/actions/me.ts` (project create/edit/delete + journal ownership)
- Test: `app/(site)/me/projectData.test.ts` (extend)

**Interfaces:**
- Consumes: `isProjectMember`, `projectMemberCount`, member roster selections.
- Produces: project list of projects the viewer owns or is a member of; per-member hours; collaborator section.

- [ ] **Step 1: Expand the project list query**

In `app/(site)/me/page.tsx`, `prisma.project.findMany` changes its `where` from
`{ userId: user.id }` to:

```ts
where: {
  OR: [{ userId: user.id }, { members: { some: { userId: user.id } } }],
},
```

Keep ordering and `include` unchanged so `toProjectCardData` still works.

- [ ] **Step 2: Keep per-member hours correct**

Confirm `attachHackatimeHours(cards, user.id)` already derives hours from the viewer's
own linked Hackatime account (`getLinkedAccount(user.id)`) and only the viewer's claims.
It does; no pooled totals. Extend `projectData.test.ts` to cover a viewer who is a
collaborator (not owner) seeing their own hours, not a project total.

- [ ] **Step 3: Authorize project write actions by membership**

In `app/actions/me.ts`, replace owner-only guards with `requireProjectMember` for
edit-project, link/unlink-own-claims, and journal create/update/delete. The delete
project action and any member-management stays `requireProjectOwner`. Journal update
must still check the entry belongs to the caller (`entry.userId === user.id`), which is
unchanged.

- [ ] **Step 4: Add the collaborator section**

`ProjectCard.tsx` / `ProjectForm.tsx`: show the roster. Owner view renders Invite panel
(code copy/link, Rotate) and per-collaborator Remove. Collaborator view renders the
read-only roster and Leave. Render the member count against
`MAX_COLLABORATORS_PER_PROJECT`.

- [ ] **Step 5: Verify**

```bash
bunx tsc --noEmit
bun test app/(site)/me/projectData.test.ts
bun test app/actions/me.test.ts
```

- [ ] **Step 6: Commit**

```bash
git add "app/(site)/me" app/actions/me.ts app/actions/me.test.ts
git commit -m "feat(projects): membership-aware project list and jounral access"
```

---

### Task 5: Per-member shipping and the deadweight gate

**Files:**
- Modify: `app/actions/submissions.ts`
- Modify: `lib/submission-accounting.ts`
- Test: `app/actions/submissions.test.ts`, `lib/submission-accounting.test.ts`

**Interfaces:**
- Consumes: `assertRosterShippingReady`, `requireProjectMember`, `isProjectMember`.
- Produces: the acting member's own `Submission`; per-(project, member) uniqueness.

- [ ] **Step 1: Resolve the acting member's project and identity**

In `submitProjectAction`, replace the owner-scoped reads with the acting user's
membership, and build the submission for the acting member, not the owner:

- `findFirst({ where: { id: projectId, userId: user.id } })` → membership check, then read
  the project by id only.
- `getLinkedAccount`, `readTrackedTime`, `hackatimeSourceUid`, and
  `sweepUnclaimedSecondsInTx` all keep using `user.id`. The reviewer identity checks
  (email, Slack ID) stay the acting member.
- The ARI identity gate already uses the acting member; keep it.

- [ ] **Step 2: Run the deadweight gate before create**

Inside the transaction, before `assertSubmissionCanBeCreated`, call
`assertRosterShippingReady(tx, current.id)`. Wrap `ProjectMembershipError` in the same
catch that already maps `SubmissionAccountingError` to a friendly message.

- [ ] **Step 3: Change per-project uniqueness to per-(project, member)**

In `assertSubmissionCanBeCreated`, change the "already submitted / accepted for this
project" check from `where: { projectId }` to `where: { projectId, userId }`. The
per-user pending cap and `assertSubmissionSourceAvailable` are unchanged (they are
already userId-scoped).

- [ ] **Step 4: Forward to ARI with the team flag**

In `lib/ari.ts` payload build, add a boolean derived from the project's member count
(`> 1`) so ARI knows the repo may legitimately appear across several independent
submissions. Wire-addition only.

- [ ] **Step 5: Verify**

Extend the accounting tests: a second member submitting the same project is allowed,
but the same member re-submitting the same project is blocked; a team with a
zero-evidence member is blocked by the gate.

```bash
bunx tsc --noEmit
bun test lib/submission-accounting.test.ts
bun test app/actions/submissions.test.ts
```

- [ ] **Step 6: Commit**

```bash
git add app/actions/submissions.ts lib/submission-accounting.ts lib/ari.ts lib/submission-accounting.test.ts app/actions/submissions.test.ts
git commit -m "feat(projects): ship per member and gate the team on real contributors"
```

---

### Task 6: Admin roster, removal rules, and owner ghosting

**Files:**
- Modify: `app/actions/admin-projects.ts`
- Modify: `app/(admin)/admin/projects/[id]/page.tsx`, `ProjectDetailForms.tsx`
- Test: `app/actions/admin-projects.test.ts`

**Interfaces:**
- Consumes: `prisma.projectMember`, `projectMemberCount`.
- Produces: admin roster read/remove; owner reassignment; removal guard.

- [ ] **Step 1: Show the roster in admin detail**

Extend the admin project detail query to include `members` with the member's user
data and, per member, their latest submission status. Add a read-only roster panel.

- [ ] **Step 2: Add admin remove-member**

`removeMemberAction` with role `ADMIN`/`SUPERADMIN`, bypassing the owner role. Blocked
when the member has a `SUBMITTED` (`or creditsAwarded != null` already settled) — resolve
the review first. Writes `AuditLog`.

- [ ] **Step 3: Add owner reassignment for ghosting**

`reassignOwnerAction(projectId, newOwnerUserId)` (admin) updates
`Project.userId` AND the `ProjectMember` roles (old owner → `COLLABORATOR` or removed,
new owner → `OWNER`) in one transaction. Validate the new owner is already a member
unless promoting an outsider into the roster under the cap.

- [ ] **Step 4: Verify**

```bash
bunx tsc --noEmit
bun test app/actions/admin-projects.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add app/actions/admin-projects.ts "app/(admin)/admin/projects" app/actions/admin-projects.test.ts
git commit -m "feat(admin): roster view, remove member, and owner reassignment"
```

---

### Task 7: Full-suite verification

- [ ] **Step 1: Run the whole suite**

```bash
bunx tsc --noEmit
bun run lint
bun test src
bun run build
```

Note: repo root has no `bun run check`; lint/type/test/build are the gates.

- [ ] **Step 2: Confirm no YSWS rule is broken**

- Two members ship one project → two submissions, two ARI reviews, two separate full
  `creditsForHours` awards. No third/split payout.
- A zero-evidence member blocks both members from shipping until removed.

- [ ] **Step 3: Handoff**

Summarise behaviour changed, the migration + backfill applied, the confirmed member
flows, and the exact validation commands run.