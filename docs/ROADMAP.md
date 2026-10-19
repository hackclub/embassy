# ROADMAP

Each item below must remove work from a maker or a reviewer without widening who can see what. Ordered by value. Effort notes are rough.

## Build, in order

- **Show the maker their own hours (half a day).** `attachHackatimeStats` (`app/(site)/me/projectData.ts:72-105`) computes `hackatimeHours` per project and `ProjectCard` (`ProjectCard.tsx:37`) declares the prop but never reads it. Render the figure on the boarding pass next to the journal count, and on the card while a submission is pending. Render `topLanguage` or stop computing it. Read-only, own data, already in the browser. Label it as tracked time, not the approved figure. If a submission exists, show both.
- **Preflight checklist on the card (one day).** `submitProjectAction` (`app/actions/submissions.ts:71-98`) builds a `missing` list at submit time, after the maker tears the stub. Evaluate the same function on `/me` and render it as a checklist. Extract it, do not duplicate it. Files: `app/actions/submissions.ts`, `app/(site)/me/ProjectCard.tsx`, `app/(site)/me/page.tsx`. Keep `checkCodeUrlPublic` advisory only. One source of truth, or a false "ready" is worse than nothing.
- **Journal tab or delete the page (one hour to two days).** `app/(site)/me/journal/page.tsx` works and nothing links to it. `MeTabs` (`app/(site)/me/MeTabs.tsx:7-11`) lists Home, Shop, Leaderboard. The only grep hits are three `revalidatePath("/me/journal")` writes in `app/actions/me.ts`. Add the tab. The dialog renderer in `ProjectCard.tsx:235-445` duplicates the page. Consolidate to one, keep the card affordance pointing at the page. Files: `MeTabs.tsx`, `journal/page.tsx`, `ProjectCard.tsx`, `JournalEntryRow.tsx`.
- **Queue age and unmissable notices (two days, email later).** No notification exists when a decision lands. Print submission age from `createdAt` on the card. Make `collectAllNotices` and `MessageEnvelope` impossible to miss. Promise no timeframe. Email waits: `lib/email/providers/loops.ts` discards the body and `lib/services/email.service.ts` must claim before sending (three more days, not this month). Files: `ProjectCard.tsx`, `noticeModel.ts`, `loops.ts`, `email.service.ts`.
- **Airtable hours override (one day plus one question).** Record `recWyuviR9b5hBCAD` sits at `1-Pending Submission` since 2026-09-30 with no `Override Hours Spent`. See `docs/HOURS-POLICY.md`. `lib/unified.ts` deliberately skips the field. Write Ari's `approved_hours`, never the raw Hackatime snapshot, blank when there is none. The record carries a minor's name, address and birth date, so confirm the automation entry condition with `@lfd` first. Wrong here ships data or eats a fine.

## Do not build

- Reviewer queue in the admin panel. Review is Ari's. `app/actions/review.ts` is five lines saying so.
- Cross-program rejection database. Niche, heavy to maintain, HQ's to build if anyone's.
- Auto-generated rejection prose. Templated rejections caused the Macondo collapse.
- Maker-facing appeal form. Ari owns re-reviews. A second channel invites appeals into DMs.
- Global maker search. At most 3 people use the admin panel. No new surfaces.
- Wider HCA OAuth scope. Makers object to `name` and `address` up front. We already store and encrypt both. Nothing to gain.

## Delete

- **Multi-tenant YSWS layer (own pass with a migration).** About 2,000 lines: `lib/ysws-context.ts` (330), `app/actions/org.ts` (419), `app/(dashboard)/dashboard/page.tsx` (299), `ApiIntegrationPanel.tsx` (179), `app/(admin)/admin/yswses/[id]/page.tsx` (288), `app/api/orders/route.ts` (194), plus `lib/roles.ts`, `/admin/roles`, `/admin/organizers`, `/admin/register-organizer`, and the `Org`, `OrgMember`, `YSWS`, `OrganizerYSWSMembership` models. One deployment hosts one programme run by one person. Keeping it means re-deriving `orgScopeFor` and `requireOrderAccess` on every new admin surface. It holds passport orders, so migrate data first.
- **Dead landing code (ten minutes each).** `app/(site)/landing/rework.css` is imported by the site layout but only `.ft-*` rules are live (`Footer.tsx`). Rename it to what it is or fold into `globals.css`. `LandingPixelBackground`, `PixelTrail`, `FooterDither` have zero importers. `PixelBlast.ts` (613 lines, the only `three` import) serves only those dead components. Update `PAGES.md` in the same commit.
- **`/vote` and `/submit` stubs.** Redirects to `/` and `/me`. Nothing links to either. `Vote` has one reader, an `_count` in `lib/airtable-sync.ts:263` nobody looks at.
- **Raffle chain, if the raffle will not run.** `/admin/raffle`, `RaffleDraw`, `lib/services/raffle.service.ts`, the `getLatestPublished` leaderboard block, plus `lib/streak.ts`, `lib/daily-streak.ts`, the Redis cache and `capturedSeconds`. A project with journal time where `capturedSeconds > 0` cannot be deleted at all (`app/actions/me.ts:454-462`). That rule exists to protect raffle tickets. Either write the raffle rules down or delete the chain.
- **Pixel theme, longer horizon.** `app/(site)/me/skin/` (260 lines) and `lib/pixel/gliderSim.ts` (705) are live and carry `/me` identity. `gliderSim.ts` is shader simulation for a decoration that `prefers-reduced-motion` skips. Decision, not a rush job.
