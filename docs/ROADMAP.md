# ROADMAP

What Embassy should have that it does not have, and what it should stop having.

Written 2026-10-05 against the tree as it stands. Nothing here has been built. Every
proposal names the files it would touch and answers the trust-boundary question
first, because that is the question that kills most of them.

Two rules bound everything below. **R8** (`#hq-engineering`, Elliott-entity ts
`1791060657.186109`): "you probably shouldn't create things you don't need, if
you don't need to have admin tools on the site, you probably shouldn't just open
up a possibly vuln". **R11** (`#meta`, Owl ts `1791118924.443929`): reviewer
burnout is a named failure mode, an org of 15 fielding DMs about store currency.
R11 is the legitimate version of R8: tooling that removes toil, without widening
who can see what.

So the question every proposal has to survive is not "is this useful". It is
**"does this remove work from a maker or a reviewer without widening the trust
boundary"**. Most plausible ideas fail it.

---

## The ranking in one line

Five things are worth building. Four of the five are maker-facing and none of them
adds a role, a permission, a table of personal data, or an admin screen. One is a
copy fix that costs an afternoon. The largest single win is deleting about 4,000
lines of speculative multi-tenant infrastructure that one person will never use.

---

## 1. Show the maker their own hours, and stop throwing that number away

**Problem.** `attachHackatimeStats` (`app/(site)/me/projectData.ts:72-105`) makes
a live Hackatime call per linked project on every `/me` load, computes
`hackatimeHours` and `topLanguage`, and hands both to the client. `ProjectCard`
declares `hackatimeHours` in its props type (`ProjectCard.tsx:37`) and
**never reads it**. The only references in the whole component are the type
declaration and one line in `ProjectCard.test.tsx:26`. `topLanguage` is not even
declared. So the app pays a network round trip per project to compute a number
it then discards, and the maker never sees how many hours their project has.

**Who has it, how often.** Every maker, every visit. It is the first question in
every YSWS help channel and it is asked as a bug report, not a feature request.
Third Space's channel is almost entirely this. Yahya, `#third-space-help` ts
`1789957064.483929`: "why is it not detecting my hours? here is my lapse it clearly
shows 10h 16m. on hackatime it says i've worked on this project for 10h 40m in the
last 3 days but for some reason on third space it's saying only 8.7h". Couchpotatoe1234
(ts `1789442704.739939`): "i have ~1.5 hours on hackatime today, but it says i
have o hours on third space". Kush Suthar (ts `1789955204.419869`, 62 replies):
"YO my friend has 10.7 hrs on hackatime but its not updating on the thirdspace
WEBSITE!!". cloudglides asked the same question himself in that thread (ts
`1789955574.050769`): "also my hours should be 10 and its showing 8.2". Those are
people who cannot reconcile two numbers, and we are a third number.

**What it would do.** Render `hackatimeHours` on the boarding pass, as plain
text, next to the journal count. Show the same figure on the project card while
a submission is pending, because the pending figure is the one the reviewer will
see. Then either render `topLanguage` or stop computing it. Files:
`app/(site)/me/ProjectCard.tsx`, `app/(site)/me/projectData.ts`.

**Trust boundary.** Does not widen it. Read-only, the maker's own data, already
fetched, already serialised to the browser today. `topLanguage` is derived from
Hackatime stats the maker already granted us scope for. Nothing new is stored and
nothing new is visible to anybody else.

**Effort.** Half a day, including a test that asserts the number is on the card.

**What could go wrong.** Two numbers on one card invite the exact confusion Third
Space is drowning in, so the hours figure must be labelled with what it is:
tracked time on Hackatime, which is not the approved figure. If a submission
exists, show both and label them. Do not round in a way that makes the tracked
figure look like the approved one.

---

## 2. A preflight check, so the maker is not told what is missing after they commit

**Problem.** `submitProjectAction` (`app/actions/submissions.ts:71-98`) computes a
precise `missing` list at submit time, after the maker has already filled in the
note-to-reviewer, torn the stub and confirmed. The message is good ("Add a
description, a code (GitHub) URL, a demo URL, the Hackatime project link, a
thumbnail image before submitting") but it arrives at the worst possible moment,
once, as an error string in a modal that closes. The maker fixes three of the
five, tears the stub again, and might hit a fifth. Nothing on the card tells them
the state before they commit.

**Who has it, how often.** Every first submission. The first point of confusion
after signup is precisely this: `/me` shows a project with no indication of
whether it is submittable, and `NewProjectButton` opens a form that does not
report which required fields Unified will reject.

**What it would do.** The same `missing` logic, evaluated on `/me` and rendered as
a checklist on the card. Same function, called earlier, so the two can never
disagree. Files: `app/actions/submissions.ts` (extract the check, do not duplicate
it), `app/(site)/me/ProjectCard.tsx`, `app/(site)/me/page.tsx`.

**Trust boundary.** No. It reads the maker's own project row and renders it back
to them. It must not surface `checkCodeUrlPublic`'s verdict as a hard block,
because that probe hits a third-party host from our server and its result is a
network call, not a fact about the maker. Advisory only. Same reasoning as
`yswsEligible`: refuse only on an explicit false, never on unknown.

**Effort.** One day. The list already exists; this is moving it.

**What could go wrong.** Showing a checklist that says "ready" and then refusing
at submit is worse than showing nothing. Keep the single source of truth, and
when the submit-time check refuses for a reason the preflight did not predict,
the preflight is wrong, not the maker.

---

## 3. Put the journal in the tab bar, or delete the page

**Problem.** `app/(site)/me/journal/page.tsx` is a full page. It is not in
`MeTabs` (`app/(site)/me/MeTabs.tsx:7-11` lists Home, Shop and Leaderboard).
Nothing in the tree links to `/me/journal`; a whole-tree grep for the string
returns only three hits, all of them `revalidatePath("/me/journal")` writes in
`app/actions/me.ts`. So the page exists, works, and is unreachable except by
typing the URL, while the same functionality is duplicated inside the project
card dialog (`ProjectCard.tsx:235-445`), which **is** reachable.

**Who has it, how often.** Only makers who already know the URL. A feature nobody
finds is not a feature.

**What it would do.** Pick one. My recommendation is to add it to `MeTabs` and
delete the duplicated journal renderer inside `ProjectCard`, leaving the dialog
for compose-only. Two journal UIs is two places for the same attach flow to
break, and the Slack evidence says attaching is where makers actually get stuck:
"I recorded a timelapse using Lookout but it's not showing up when I try to
attach it to my journal" (`#fallout-help`, Mohamed Mohamed Khairy), "can we
select which timelapse we can post a devlog on in harddware project?"
(`#stardance-help`, Eannnn). Files: `app/(site)/me/MeTabs.tsx`,
`app/(site)/me/journal/page.tsx`, `app/(site)/me/ProjectCard.tsx`,
`app/(site)/me/JournalEntryRow.tsx`.

**Trust boundary.** No.

**Effort.** Two days if consolidating, one hour if only adding the tab. Do the
cheap half now and treat the consolidation as separate.

**What could go wrong.** The dialog is how journaling is reached today and it is
one click from the card. If the page becomes the only place, that is one more
click for the common case. Keep the card's "write an entry" affordance pointing
at the page rather than embedding a second composer.

---

## 4. Say what is in the queue, once, without promising a time

**Problem.** We send no notification of any kind when a decision arrives (see
D1.14, which is right that email must wait for the Loops body bug and the dedupe
race). In the meantime the maker has exactly one signal: the state badge on their
card, which they have to go and look at. Q8 already decided we promise no
review timeframe, and that is still correct.

**Who has it, how often.** Every maker with a pending submission, and it is the
direct cause of the DM pressure R11 describes. The same ask appears as a feature
request from other programs' makers: "can the maocndo heads just show the queue
countdown, like live number of how many projects are in review. Cuz some people
are going crazy" (`#meta`, Ibrahim ts `1788713809.627099`, 53 replies), and "I
just see a lot of people asking when are they going to get funding?" (javi
murray ts `1786385112.208809`, 96 replies). Emma's Macondo post in the same
channel puts a number on the queue it wants visibility of: "The first pass review
queue is 700+ with second pass review queue being 300+" (ts `1788290201.959999`,
845 replies).

**What it would do.** Three parts, in this order.

1. On the project card, for a pending submission, print how long ago it went in.
   That is `createdAt`, a fact we already hold. Not a promise, an age.
2. Make the existing envelope impossible to miss. `collectAllNotices` and
   `MessageEnvelope` are already there and already carry the reviewer's note.
3. Only then, once the copy is honest and the age is visible, revisit email. When
   it happens, `lib/email/providers/loops.ts` must stop discarding the body and
   `lib/services/email.service.ts` must claim before it sends.

Files: `app/(site)/me/ProjectCard.tsx`, `app/(site)/me/noticeModel.ts`,
`lib/email/providers/loops.ts`, `lib/services/email.service.ts`.

**Trust boundary.** Part 1 and 2: no. Part 3 is where it gets interesting, and
the answer is still no, because the email goes to the maker's own address with
the reviewer's own words and nothing an admin can read. The risk is delivery
correctness, not disclosure.

**Effort.** Parts 1 and 2 are two days. Part 3 is three and is the only piece
here I would not do this month.

**What could go wrong.** An age with no estimate reads as "it has been too long"
after about a week, which is the thing makers are already angry about. Pair it
with an honest line about who reviews and that review happens outside the app, so
the maker knows a human is the queue, not a broken button. And do not let the age
tick past a threshold and change tone. That is a promise in disguise.

---

## 5. Fix the one thing that is currently costing money

**Not a feature. It outranks all four above.**

`docs/HOURS-POLICY.md` and `docs/FINDINGS.md` 2 and 2a: the single record in the
YSWS Project Submission table, `recWyuviR9b5hBCAD`, has `Override Hours Spent`
absent, which is spot-check verdict #8, a fine. It has sat at
`1–Pending Submission` since 2026-09-30, so it has not reached Unified and the gap
year has not been paid for it. It carries a full name, a home address and a date
of birth, and its author is 16. Filling the hours field may be what releases the
automation, which would copy a minor's home address into a third-party system.

`lib/unified.ts` deliberately does not write the field, on the defensible
reasoning that hours are a reviewer's judgement. The result is that the app does
not write it and no human has either. Option 2 in HOURS-POLICY.md is right: write
Ari's `approved_hours`, never our raw Hackatime snapshot, and leave the field
blank when there is no figure.

**Trust boundary.** This is the one proposal that touches money, and the guard is
the whole point. It writes a reviewer's number into a field called "Override",
never the app's own figure. Anything else is the app claiming hours for a maker
with nobody having looked, which R1 makes our liability.

**Effort.** One day for the code, plus the owner answering one question to
`@lfd` in `#hq-engineering`: what is the automation's entry condition. That one
answer settles both the fine and the minor's data, and it is a question about
someone else's automation.

**What could go wrong.** Getting it wrong ships a blank-hours record to Unified,
which is the fine we are already sitting on. The existing record also predates
the over-18 gate, so the decision about whether to release it is one decision,
not two.

---

## Not worth building

Naming these is the useful part. Each is a real idea that survives a casual read.

**A reviewer queue in the admin panel.** Already ruled out in D1.12 and still
right. Review is Ari's; `app/actions/review.ts` is five lines saying so. The
failure mode this invites is an admin deciding something the webhook would
overwrite.

**A cross-program rejection database.** Shashwat proposed it in `#meta`
(ts `1791136668.958909`) and it is the most argued-through idea in the thread:
Chika Mustafa, mattseq and xvcf all landed on "just review it", and mattseq's
closing argument ("it would just be very niche and overall not worth the effort
to maintain") is the part that survives. It is also HQ's to build, not ours.

**Auto-generating rejection prose.** D1.12 rules it out and R10 is the reason. A
templated rejection is the exact artefact that produced the Macondo collapse.

**A maker-facing appeal form.** Ari owns re-reviews. A second channel invites
appeals into a DM.

**Global maker search in the admin panel.** D1.12 rules it out. The owner's own
"at most 3 people gonna check the admin panel" is the argument R8 was written to
refuse.

**Anything that widens the HCA OAuth scope.** There is real, repeated evidence
that asking for `name` and `address` up front is unwelcome. jmw, `#meta` ts
`1790205327.655709` (116 replies): *"i feel like too many programs that i've seen
ask for the 'name' or 'profile' HCA scopes, which include the user's real name,
when it is not necessary for the program."* parking_turkeys in the same thread
(ts `1790209728.876729`): *"pretty sure someone could find my address with that :/
i dont tell people my full name ever."* santi's answer in that thread is that
Macondo requests the minimum first and the rest at ship time. We already store
all of it and encrypt it, so there is nothing to gain and something to lose.

---

## What to remove

Deleting is a legitimate answer and here it is the biggest one available.

### The multi-tenant YSWS hosting layer. Delete it.

Roughly 2,000 lines across `lib/ysws-context.ts` (330), `app/actions/org.ts`
(419), `app/(dashboard)/dashboard/page.tsx` (299),
`app/(dashboard)/dashboard/ApiIntegrationPanel.tsx` (179),
`app/(admin)/admin/yswses/[id]/page.tsx` (288), `app/api/orders/route.ts` (194),
plus `lib/roles.ts`, `/admin/roles`, `/admin/organizers`,
`/admin/register-organizer`, and the `Org`, `OrgMember`, `YSWS` and
`OrganizerYSWSMembership` models.

This exists to let one deployment host many YSWS programmes, each with its own
organizer, org scope and API key. **Embassy hosts one programme, run by one
person.** felix said the same thing in `#hq-engineering` ts `1791058806.458299`,
replying to "what would a ysws have admin-side?": "not even every ysws has an
admin site".

The cost of keeping it is not just the lines. It is that `orgScopeFor` and
`requireOrderAccess` have to be re-derived on every new admin surface (PAGES.md
records one already-fixed instance where the read path was org-scoped and the
page was not), and it is a second authz axis to reason about next to the
ADMIN/SUPERADMIN tier. R8 says do not open a surface you do not need. This is
the largest such surface in the repo.

Caveat, stated plainly: it carries passport orders, so deletion is a schema
change with real data behind it. Do it as its own pass with a migration plan,
not as a drive-by.

### `rework.css` and the dead landing components

`app/(site)/landing/rework.css` (124 lines) is imported by the site layout, but
every rule in it is `.ft-*`, and the only consumer of those classes is
`app/components/Footer.tsx`. It is a footer stylesheet with a misleading name and
a stale header comment claiming 900 lines. Either rename it to what it is or fold
it into `globals.css`. Ten minutes.

`LandingPixelBackground`, `PixelTrail` and `FooterDither` have **zero importers**.
Each is defined in `app/components/` and referenced by nothing else in the tree.
`PixelBlast.ts` (613 lines) is the only `three` import in the whole repo, and its
only two callers are `LandingPixelBackground` and `FooterDither`, both of which
are themselves dead. That is the WebGL layer the owner reverted in `bed16fe`,
plus about 900 lines of three.js and shader maths, currently shipping as a
dependency and a bundle for nothing.

**Caveat:** PAGES.md documents these as live and describes their behaviour in
detail. Deleting them contradicts a document. That is the point of the
deletion, but update PAGES.md in the same commit.

### `/vote` and `/submit`

Both are redirect stubs, `/vote` to `/` and `/submit` to `/me`. Nothing in the
tree links to either. `Vote` is a model with a `Submission.votes` relation and
exactly one reader, an `_count` in `lib/airtable-sync.ts:263` that writes a
column nobody looks at. Ten minutes including the model.

### The raffle

`/admin/raffle`, `RaffleDraw`, `lib/services/raffle.service.ts`, the
`getLatestPublished` block on the leaderboard. Q15 records that the code lets the
same maker win every draw, that no published rule exists either way, and that
this is an undecided policy question rather than a defect.

It also depends on the daily-streak machinery (`lib/streak.ts`,
`lib/daily-streak.ts`, the Redis cache) which exists to feed it, and
`capturedSeconds` exists mainly to feed the leaderboard and the raffle. That is a
real dependency chain for a mechanic whose rules nobody has written down.

The reason it matters beyond the line count is `app/actions/me.ts:454-462`: a
project with any journal entry where `capturedSeconds > 0` **cannot be deleted at
all**, and the maker is told so in those words. That is a real maker-facing
constraint and it exists to protect raffle tickets. So: if the raffle is not
going to run, delete it, and the undeletable-project rule goes with it. If it is
going to run, write the rule down first. What I would not do is leave it in the
indeterminate middle.

### The pixel theme, on a longer horizon

`app/(site)/me/skin/` (260 lines) and `lib/pixel/gliderSim.ts` (705) are live,
unlike their dead siblings above. They are not going to be deleted on my
recommendation, because `/me` is where makers actually are and the theme is
load-bearing for the product's identity. But `CODE_STYLE.md` says one palette and
`CONTEXT.md` section 4 sets GOV.UK, and `gliderSim.ts` is 705 lines of shader
simulation for a decoration that `prefers-reduced-motion` skips entirely. Worth
a decision, not worth a rushed one.

---

## The strongest evidence, cited

**That makers cannot see their own hours, and that this is a known category of
complaint.** Third Space's help channel is a wall of it. Yahya,
`#third-space-help` ts `1789957064.483929`: *"why is it not detecting my hours?
here is my lapse it clearly shows 10h 16m. on hackatime it says i've worked on
this project for 10h 40m in the last 3 days but for some reason on third space
it's saying only 8.7h"*. Kush Suthar, same channel ts `1789955204.419869`:
*"YO my friend has 10.7 hrs on hackatime but its not updating on the thirdspace
WEBSITE!!"*, a thread with 62 replies. cloudglides, in that same thread (ts
`1789955574.050769`): *"also my hours should be 10 and its showing 8.2"*. We
compute the number and throw it away.

**That reviewers are fielding DMs about money, which is R11 in its own words.**
Owl, `#meta` ts `1791118924.443929`, 54 upvotes: *"I've been seeing a lot of
people who submitted projects begging and DMing reviewers and me about when
they'll get their [store currency] so they can spend it and get their stuff ...
they will get their [store currency] ... But somehow, people still don't seem to
have the patience for it."* That post carries 54 upvotes. Elliott-entity replied
in the same thread that DMs and harassment "has become apart of reviewing and
being helpful in Hack Club", and several others said they had seen the same
thing in their own programmes.

**That vague rejections are the failure everyone names.** Ee Xuan, `#meta` ts
`1791184306.541619`, on Macondo: *"If an individual reviewer reached an individual
rejection decision, there should be an individual reason behind that
decision."* The community poll attached to that post ranks "provide clear
explanations for rejected projects" second at 35 votes. This is R10, and the
webhook already does the right thing (it appends the hours line and flags an
unexplained deflation), which is worth saying out loud: the thing Macondo is being
criticised for is the thing we already built.

**That rules nobody can find cause more confusion than rules that are wrong.**
Carlisle Poe, `#meta` ts `1791151318.199859`, replying to "the universal rules
are already public and clear": *"If I recommend my friend join
terra.hackclub.com ... where are they going to see anything about the universal
rules? AFAIK there is no link or anything for them to even know that there are
universal rules. And this is true with most YSWSs."* And cloudglides, in the
thread above it: *"I'm a newbie. I read the unified FAQ, it states that 33% AI is
allowed. I do 3am and get rejected because no AI is allowed. Looks pretty
confusing to me"* (ts `1790869352.541859`). Our landing FAQ
(`content/faq-links.json`, 26 lines, six questions) answers "How many hours do I
need?" and "Can I submit twice?" and says nothing about what a project is, what
the review criteria are, or what the AI position is. Four of the six questions
are about passports.

There is also a first-hand version of the same gap on our own channel. Lexy
Perkins, `#embassy` ts `1789252932.607139`: *"btw this page should probably be
updated to the new name of the channel https://embassy.hackclub.com/how-it-works"*.
There is no `how-it-works` route in the tree.

---

## What I could not determine

- **Whether Ari shows makers anything at all.** Ari's docs were behind a sign-in
  wall for the whole of this run (Q3). If Ari has its own maker-facing status
  page, proposal 4 is partly redundant and I would rather not build a second one.
  `@hackclub/ari` ships `docs/webhooks.md`, which is a contract, not a UI.
- **Whether the live Airtable automation is the hardened one.** `Q6` and `Q20`
  leave this unauditable from this repo. The bridge server and the live automation
  are both outside the tree. If records still reach Unified through Airtable
  rather than through `pushFinalSubmission`, none of our validation runs, and that
  is a larger risk than anything in this document.
- **How many makers Embassy actually has.** No production database access, so
  every "how often" above is a structural argument (per submission, per visit)
  rather than a count. That is enough to rank; it would not be enough to
  prioritise against something with a real number attached.
- **Whether a maker can currently resubmit after changes are requested.** The
  code says yes: `assertSubmissionCanBeCreated` refuses only when an existing
  submission for the project is not `REJECTED`, and `assertSubmissionSourceAvailable`
  ignores rejected rows. Whether the *reviewer* sees it as the same project depends
  on Ari's `external_id` semantics, which Q23 read as "sending the `external_id`
  again ships the project again as a new version". If that is right, a resubmission
  is a new ship to Ari and the previous reviewer note may not travel with it,
  which would be a maker-facing problem worth its own entry here.
- **Whether `embassy.hackclub.com/how-it-works` ever existed.** Lexy Perkins linked
  it in `#embassy` ts `1789252932.607139` as a page that "should probably be
  updated to the new name of the channel". There is no such route in the tree. It
  is either dead or was never built, and I could not tell which from Slack.