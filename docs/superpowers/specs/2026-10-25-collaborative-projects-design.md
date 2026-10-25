# Collaborative (team) projects — design

Date: 2026-10-25

## Problem

Today a project belongs to exactly one maker. `Project.userId` is a single owner, a
project's Hackatime link is a single array on the `Project`, submission reads one
maker's tracked hours, ARI reviews one identity, and settlement credits one user.
Hack Club YSWS explicitly supports building with other people, and the rules that
govern it are public (see "Building with other people" in the Pixl docs). Team work
is common enough that making people fork projects or pick one owner to "own" the whole
ship is a real gap that pushes makers to either fake a solo project or leave teammates
out of the credits.

This is the first slice of team projects. It lets a project have an owner plus up to
four collaborators, lets everyone track their own time and journal against the same
project, and pays each contributor in full for their own reviewed hours — it never
splits or reduces anyone's payout.

## YSWS guidelines applied

These are the rules this feature must not violate. They are sourced from the Pixl
collaboration docs, the closest published statement of Hack Club's team policy, and
are consistent with the FAQ language in the other YSWS (CloudFALL, Moonshot).

| Rule | Consequence in Embassy |
| --- | --- |
| Collaborating never splits or reduces any payout | Pay is per person, from their own reviewed hours, never a fraction of a shared pool |
| Everyone tracks their own time | Each member links their own Hackatime account and own project names; there is no shared time pool |
| Members are processed on their own | Each member gets their own `Submission` (own hours, own ARI review, own credit award) against the shared `Project` |
| Zero-work collaborators are fraud, and they sink the whole team, not just themselves | A listed member with no evidence (own Hackatime time, journal entries, commits) blocks the team from shipping until the roster is fixed |
| One owner; collaborators have nearly full access except managing the team and deleting the project | Owner-only actions: invite, remove, rotate code, delete. Collaborators edit the project and journal freely |

Design follows the Macondo take on team size: one owner + up to 4 collaborators.

## Goals

- Let a project have 1 owner + up to 4 collaborators.
- Each member links their own Hackatime projects and writes their own journal entries
  against the shared project.
- Each member can submit the shared project once, gets their own ARI review of their
  own hours, and is credited in full when approved. Collaboration neither splits nor
  reduces payout.
- Zero-work members cannot ride a team to credits. Listing one without evidence blocks
  the team from shipping.
- Existing solo projects keep working with zero data changes (owner becomes the single
  member).
- Durable, idempotent accounting, retry-safe, additive schema only.

## Non-goals

- Automatic payout splitting or shared-hour pools. Time and pay stay strictly per person.
- Live multi-user editing or commit attribution. We trust each member's Hackatime and
  journal; the version-control repo already records who contributed what.
- Invite escalation beyond the simple join code. No email reminders, no approvals step
  on the invitee's side beyond accepting.
- Changing the owner after the project exists. Owner is immutable for the round, like
  Macondo; ghosting is handled by admin reassignment, not by the owner UI.
- Time-based splitting or hourly rates (Embassy awards `creditsForHours`, no tiers).

## Decisions

| Decision | Choice |
| --- | --- |
| Team size | 1 owner + up to 4 collaborators (`MAX_PROJECT_MEMBERS = 5`) |
| Ownership | `Project.userId` remains the immutable owner; a `ProjectMember` row pins the owner plus collaborators |
| Join flow | Owner-generated invite code, owner can rotate; invitee accepts with `/join/{code}` or entering the code |
| Access | Collaborators: edit project, write journal entries, link their own Hackatime, submit their own ship. Owner-only: invite/rotate, remove, delete project |
| Shipping | One `Submission` per member per project, each with the member's own hours and ARI review |
| Payout | Each member's accepted submission is credited in full from their own reviewed hours; no splitting |
| Deadweight gate | Before a ship is forwarded, every listed member must have evidence (own Hackatime claims with time + at least one journal entry). A member without it blocks the team and is named |
| Existing projects | Backfill one `ProjectMember` (owner) per existing `Project`; behaviour otherwise unchanged |
| Scheme additions | `ProjectMember` model only; new nullable fields on `Project` for the invite code |

## Data model

Additive only.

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

On `Project`:

- `members ProjectMember[]`
- `inviteCode String? @unique`
- `inviteCodeRotatedAt DateTime?`

`Project.userId` keeps meaning "owner" and stays back-compatible. The owner is a
`ProjectMember` row with `role = OWNER`. `User` gains `memberProjects ProjectMember[]`.

`Project.hackatimeProjects` stays a project-level convenience array owned by the
owner. Real per-member time lives in `ProjectHackatimeClaim`, which is already keyed on
`(userId, projectId, name)` and `@@unique([userId, name])`, so it already models
"each member links their own project names against the shared project" with the
existing one-project-per-user-name rule intact.

Per-member shipping reuses `Submission`, which already carries `projectId`, `userId`,
`hackatimeSourceUid`, `hackatimeSourceProjects`, `hackatimeHours`, `ari*`, and
`creditsAwarded`. No new submission columns are required. A team project's submissions
are distinguished at query time by selecting where `project.id` matches and grouping by
`userId`.

## Member lifecycle

### Invite

Only the owner generates a code. `Project.inviteCode` and `inviteCodeRotatedAt`. The
owner can rotate, which nulls the old code and writes a new one. Rotating does not
kick existing members.

### Join

`GET /join/{code}` and a code-entry box. A signed-in maker redeems a valid, unexpired
code:

1. Verify the code matches a `Project.inviteCode`.
2. Verify the maker is not already a member (idempotent join returns the existing row).
3. Enforce the cap: rejecting when the member count (including the owner) would exceed
   `MAX_PROJECT_MEMBERS`.
4. Insert a `COLLABORATOR` row. Insert is atomic and `@@unique([projectId, userId])`
   is the idempotency key.
5. Redirect to the project on the maker's dashboard.

Codes are single-use per redeem, not per seat, so the owner can share one code with
several friends until the cap fills.

### Leave / remove

A collaborator can leave (delete their own row). The owner can remove any
collaborator. Removing a member who already has an accepted, settled submission does
not claw back paid credits — the ship already happened. Removing is blocked for a
member with an in-flight (SUBMITTED) submission; resolve the review first. Leaving and
removing re-report the member count so the cap can be re-opened.

### Owner

`Project.userId` is immutable for the round. If an owner disappears, an admin reassigns
the owner row (update the `ProjectMember.role` and `Project.userId` in one
transaction). There is no self-serve owner transfer in this slice.

## Access rules

Every project page and server action must authorize the caller by membership, not by
`userId === owner`.

- Read project: owner or any collaborator.
- Edit project details (title, description, URLs, thumbnail): owner or any
  collaborator.
- Link/unlink own Hackatime claims on the project: any member, for their own claims.
- Write/delete own journal entries on the project: any member, for their own entries.
- Invite, rotate, remove members, delete project: owner only.
- Submit: any member, for their own submission of the shared project.

The `me` page project list changes from `where: { userId: user.id }` to "projects the
viewer owns or is a member of", `where: { OR: [{ userId }, { members: { some: { userId } } }] }`.

## Shipping and accounting

### Per-member submission

Each member ships the shared project independently:

- The member must have their own linked Hackatime (`getLinkedAccount(member.id)`), own
  claimed project names, and their own hours read from their own account.
- `Submission.userId = member.id`, `projectId = shared project`.
- `hackatimeSourceUid`/`hackatimeSourceProjects` are the member's own, which keeps
  `assertSubmissionSourceAvailable` correct: a member can never double-count their own
  time in two ships, and two different members may legitimately both ship the same repo
  (different `hackatimeUid`s).

### Changes to the submit flow (`submitProjectAction`)

- Project lookup changes from `findFirst({ where: { id, userId } })` to membership:
  the acting user must be a member of the project, and the submission's `userId` is the
  acting member, not the owner.
- The **deadweight gate** runs before create: every `ProjectMember` must have (a) at
  least one `ProjectHackatimeClaim` with recorded seconds for this project and (b) at
  least one non-empty `JournalEntry` on this project. A member failing the gate blocks
  creation with a message naming who is missing evidence. The owner resolves it by
  removing the member (if unreachable) or nudging them to ship.
- `assertSubmissionCanBeCreated` uniqueness for "already submitted this project" changes
  from project-wide to `(projectId, userId)` — one submission per member per project. The
  per-user pending cap and the source-reservation checks are unchanged.

### Double-dip

`findDoubleDip` compares `githubUrl`/`demoUrl` globally, so a team repo can't be
resubmitted as another team's or solo project. Per-member, `ProjectHackatimeClaim`
`@@unique([userId, name])` and `assertSubmissionSourceAvailable` already stop one member
using the same time twice. No new double-dip logic.

### Settlement (`settle-approved.ts`)

Unchanged per submission. Each member's own row is settled independently:
`addCredits({ userId: submission.userId, amount: creditsForHours(approvedHours) })`.
Because sessions are per member, this automatically pays every contributor in full and
never splits. `reverseSubmissionCredits` already keys off `submission.userId`.

### ARI

Each submission already sends its own identity (email, Slack ID) and its own
`ariHackatimeProjects` / `ariTechnicalFeatures`. Add a per-submission field telling ARI
the submission is part of a team so its review knows to expect the other members'
independent evidence, and why the shared repo URL is expected to be reviewed more than
once (once per member). This is a wire addition only; it does not change how Embassy
awards credits.

## UI (maker side)

- Project card and project editor gain a Collaborators section (owner view) /
  Members list (any member view).
- Owner: `Invite a collaborator` panel shows the code; `Copy code` / `Copy link`
  (`/join/{code}`); `Rotate code`; remove buttons per collaborator.
- Collaborator: sees the roster read-only and a `Leave project` action.
- Journal and Hackatime linking already operate per user; the only change is that the
  project they attach to is shared.
- Submit panel shows the shared project and names the current member's own hours, not a
  pooled total.

## Admin (maker support)

- Admin project detail shows the member roster alongside the owner.
- Admin can remove a member blocking the team gate, resolve in-flight reviews, and
  reassign the owner in the ghosting case.
- Flagging a project already withdraws every forwarded submission from ARI
  (`flagProjectAction` iterates `submission.findMany({ where: { projectId } })`), which
  now correctly covers all members automatically.

## `Project.hackatimeProjects` nuance

The owner convenience array is set by the owner's linking UI. Member submissions read
their own `projectId`-scoped claims, not `Project.hackatimeProjects`. Where a member
view lists "hours for this project," derive them from that member's claims + their own
Hackatime account, mirroring `attachHackatimeHours(cards, userId)`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `MAX_PROJECT_MEMBERS` (constant, not env) | `5` | owner + 4 collaborators |

No new secrets. Invite codes are stored hashed like recipient tokens
(`recipientTokenHash` precedent) or as opaque cuids; the plaintext code is shown only
to the owner.

## Files

- `prisma/schema.prisma` + migration (backfill included)
- `lib/membership.ts` — `projectMemberCount`, `requireProjectMember`, `assertRosterShippingReady`
- `app/actions/project-members.ts` — invite, rotate, join, leave, remove
- `app/(site)/me/page.tsx`, `projectData.ts` — membership-based list and per-member hours
- `app/(site)/me/ProjectCard.tsx`, `ProjectForm.tsx` — collaborator section
- `app/actions/submissions.ts` — membership lookup, per-member source, deadweight gate
- `lib/submission-accounting.ts` — per-(project, member) uniqueness
- `app/join/[code]/page.tsx` — redeem flow
- `app/actions/admin-projects.ts` + admin project detail — roster management, owner reassign
- `lib/ari.ts` — team flag on the outgoing submission
- `lib/constants.ts` — `MAX_PROJECT_MEMBERS`

## Testing

`bun test` covers what we depend on being right:

- membership: count and cap enforcement, idempotent join, join past cap rejected
- access: owner vs collaborator authorization on every server action boundary
- deadweight gate: a member without time/evidence blocks; removing them unblocks
- per-member submission uniqueness and per-member source reservation
- settlement unchanged: two members of one project each settle their own full award
- invite-code rotation and redemption, expired/malformed codes
- backfill: existing projects get exactly one owner member, behaviour preserved

Presentational components are not tested.

## Rollout

1. Migration + backfill to existing projects; confirm no solo flow changes.
2. Enable owner invite on a dev/coordinator account first; join with a second account,
   cap, rotate, leave, remove.
3. Team of two ships: confirm two independent submissions, two ARI reviews, two full
   payouts.
4. Introduce a zero-evidence third member; confirm the gate blocks shipping for the whole
   team and that removing them unblocks it.
5. Admin ghosting path: remove member with in-flight review blocked, owner reassign works.

## Risks

- Removing a member who already settled does not claw back credits; a team that "kicks"
  someone after acceptance could argue the payout. Mitigated because removal is blocked
  for in-flight reviews and the reviewer sees the roster; documented for the admin.
- A member re-linking a teammate's exact Hackatime project name is prevented per user by
  `@@unique([userId, name])`, but the same GitHub repo legitimately belongs to several
  members; reviewers must expect repeated repo URLs across a team's submissions.
- Team size abuse (a 5-person team all shipping the same small repo) is legal under the
  guidelines but concentrated; the admin roster view makes this visible.
- Invite-code leaks: owner-visible-only plaintext, hashed at rest, rotation. Codes grant
  nothing by themselves until a signed-in maker redeems and joins the roster.