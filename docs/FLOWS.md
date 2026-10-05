# Flows

What a maker actually does in `/me`, step by step, and the decisions baked into
those steps. This file covers the maker's own pages. Everything outside `/me` is
in `docs/PAGES.md`, the HTTP surface is in `docs/API.md`, the palette and the
focus contract are in `docs/DESIGN.md`, and the rules being obeyed here (R1 to
R17) are in `CONTEXT.md`.

Source carries no comments (`CODE_STYLE.md`), so this is where the reasoning
lives. Every claim below is checkable against the file named beside it.

Where a maker-facing string is quoted it is verbatim, because these strings are
the product's voice and they should not drift. A handful of them contain an em
dash in the source; those are written `[dash]` at the right place rather than
misquoted, and the fully rendered example for the envelope's accessible name is
pinned at `ProjectCard.test.tsx:112`.

## The maker's route

| Route | What it is |
| --- | --- |
| `/me` | Projects, as tickets. The submit control lives here |
| `/me/journal` | The build log across every project, plus the composer |
| `/me/shop` | Spend credits |
| `/me/leaderboard` | Daily-streak leaderboard and the last raffle winner |

All four sit under `layout.tsx`, which is `force-dynamic` and redirects an
anonymous visitor to sign in. `MeTabs` is mounted by each page and is the only
navigation between them; `/me/journal` is reachable from a project card but is
not a tab.

## Sign in and link the two accounts

Sign-in is Hack Club ID. `/me` then offers one of two things, decided by whether
`User.hackatimeUid` is set.

Unlinked, the maker gets a `link hackatime` `PixelButton` pointing at
`/api/hackatime/authorize`, beside `+ new project` at the head of "Your
projects". Linked, no button. The return lands on `?hackatime=<status>` and
`page.tsx` turns each status into a banner:

- `linked`: "Hackatime linked", "Your credits are ready to spend in the shop."
- `unlinked`: "Hackatime unlinked", "Your Hackatime account has been disconnected."
- anything else: no banner, because `?hackatime` other than those two falls
  through the Hackatime-specific branches and only Lapse's catch-all is
  checked separately.

Lapse is linked from `/me/journal` ("Connect Lapse") and reports through
`?lapse=<status>`, which `lapseNotice()` turns into a sentence. Every value
needs one, or a failed link reads as a no-op: `denied`, `state_mismatch`,
`token_error`, `already_linked`, `unconfigured`, and a default.

Both OAuth callbacks are documented in `docs/API.md`: the state cookie binds the
user id, the cookie has a 10 minute TTL, and a refusal is logged to a durable
store.

## Create a project

`+ new project` opens `TicketDialog variant="project"` around `ProjectForm` with
`modern`, which is what swaps the dark `.pix-field` chrome for the `.gl-*`
receipt chrome. `TicketDialog.test.tsx` pins that New project, Submit and Edit
all render the same shell, so a future edit cannot quietly restyle one of them.

The form, in order:

1. **Project title.** Required, 2 to 80 characters. Trimmed server-side.
2. **Description.** Optional to fill, but the submit path refuses without it.
   Max 1000.
3. **Hackatime projects.** A checkbox popover fed by `/api/hackatime/projects`,
   max 10. Already-linked names stay selectable even if Hackatime no longer
   lists them. If Hackatime is not connected the field shows "Hackatime not
   connected" and a `Link Hackatime` anchor. A hidden
   `hackatimeProjectsReady` input tells the server the picker has rendered, so
   an empty selection means "deselected all" rather than "not loaded yet";
   without it, saving mid-load would wipe the linked projects.
4. **Code URL** and **Demo URL.** Both `type="url"`, both optional until submit.
5. **Thumbnail.** `ImageUpload` with `max={1}` and the hint "required to submit
   for review".
6. **AI declaration.** Optional, max 1000. Sent to Ari as `meta.ai_declaration`,
   sliced to 500 there.

The URL validator is stricter than `type="url"`. `httpUrl` in
`app/actions/me.ts` refuses credentials in the URL and non-publicly-routable
hosts, with the messages "Remove the username:password@ from the URL" and "That
address isn't reachable from the public internet".

Success is `{ ok: "Project added." }` and the dialog closes. Editing the same
project reuses the same form and returns "Project updated."

**The Hackatime draft.** If the maker clicks `Link Hackatime` from inside the
new-project form, `stashDraft()` writes the typed-but-unsaved fields to
`localStorage` first, because the OAuth round trip is a full navigation that
unmounts the dialog. `NewProjectButton` restores the draft only when it finds
`?hackatime=linked` and the draft is under 24 hours old, then strips the status
param so a refresh does not reopen the dialog. Edit forms skip the stash
entirely, since there is no edit dialog to restore into.

**Deleting.** The edit dialog holds a separate destructive form with a
`window.confirm` that names the entry count: `Delete "<title>"? This also
deletes its N journal entries.` It goes through `deleteProjectAction`.

## Attach images

Two routes, both through `uploadImageFile` in `uploadImage.ts`:

- `ImageUpload` picks a file with a real `<input type="file">`, previews it,
  and lets the maker remove it. Prefixes are `thumbnails` and `journals`.
- `useImagePaste` intercepts a paste containing image files, uploads each, and
  inserts `![alt](url)` at the cursor. `InlineImageButton` is the click
  equivalent.

Client-side: `MAX_IMAGE_BYTES` is 5 MB and the type must start with `image/`.
The strings are "Image is too large (maximum 5 MB)." and "That file isn't an
image." The server re-validates independently; the prefix header is only a
label, `lib/image-upload.ts` is the authority.

The file input's `accept` list is `image/png,image/jpeg,image/webp,image/gif,image/avif`.
`ImageUpload` uses a `<label htmlFor>` rather than a `<span>`, because the input
has no implicit accessible name and a bare span announced "choose file, no
name".

## Write a journal entry

Two composers, one component. `LogComposer` with a `projectId` is the per-card
build log dialog; with `projects` it is the top of `/me/journal`, where a
`<select name="projectId">` picks the project. The page refuses to render a
composer with no projects and says "Create a project first [dash] every build log
entry belongs to one."

The composer is a sheet with a write/preview tab pair. Submit is disabled until
the trimmed body reaches 10 characters, and the counter reads "10 characters
min", then "N more to log", then "N characters".

An entry is `title` (max 120), `content` (required, min 10), `entryDate`, up to
4 images ("Attach at most 4 images") and up to 8 lapses ("Attach at most 8
lapses").

**Lapses.** `LapsePicker` pages `/api/lapse/timelapses` and normalises the HTTP
status away from the message: a 401 or a `link_required` body reads "Link Lapse
to browse your timelapses.", a 503 or an `unconfigured` body reads "Lapse linking
is not set up in this environment yet [dash] attach a lapse once the keys are
configured.", and an empty list reads "No published lapses yet [dash] record one
in Lapse, then come back." A lapse already attached to another journal renders
disabled with the label "attached elsewhere", so the maker can see it exists
without double-claiming it. Eight is the ceiling in both the picker and the zod
schema.

**Attachments freeze.** `resolveLapseEvidence` resolves ids into `lapseEvidence`
at save time and keeps the real titles. An id that cannot be resolved (Lapse was
down while saving) stays as a plain chip, so saving an edit cannot silently drop
it.

**Hours.** `saveJournalWithTime` claims Hackatime time, and the delta rule in
`lib/journal-time.test.ts` is the whole of it: the first entry for a project
claims everything Hackatime holds, every later entry claims only what is new
since the sum of prior claims. Time is never re-claimed and never goes
negative. A failure to claim never fails the save; it comes back as a sentence
appended to the receipt, from `claimMessage()` in `app/actions/me.ts`:

- "N minutes claimed from Hackatime." or "under a minute claimed from Hackatime."
- "no new tracked time to claim."
- "link a Hackatime project to start claiming tracked time."
- "link Hackatime to start claiming tracked time."
- "Hackatime couldn't be read, so nothing was claimed [dash] your next entry
  picks it up."

The receipt reads `Journal saved · <claim sentence>`. It lives in a
`role="status"` region, and `ComposerForm` is keyed on `state.savedId` rather
than on `state.ok`, because that message repeats across saves and keying on the
message would leave the old text mounted so a second submit re-posts a
duplicate.

The journal rate limit is 30 per hour per user (`RATE_LIMITS.journal`), and the
same write expires `LEADERBOARD_TAG` with `expire: 0`.

## Submit for review

The submit control is the tearable stub on the right of the ticket. Only a
project that is not `SUBMITTED` or `ACCEPTED` gets one, so a ticket already in
review has no right-hand column at all rather than a stub that looks tearable.

### The dialog

`TicketStub` is a 76px column with a dashed perforation down its left edge. It
arms on a pointer press in the top 15% of the seam, advances on drag, and
completes at 0.95 (`advanceTicketCut` in `ticketCut.ts`, with a test). A click
on the paper does the same thing without the gesture, so the submit path does
not require a drag. The accessible name is "Cut the ticket to submit
<title> for review".

Completing the cut animates the paper away over 420ms, or instantly under
`prefers-reduced-motion`, and then calls `onCut()`, which opens the confirm
dialog. The card re-keys `TicketStub` when the dialog closes, which is what puts
the perforation back after a cancelled confirm.

The dialog is `TicketDialog variant="project"` titled `Submit <title>`, holding:

- an optional "Note to reviewer" `AutoGrowTextarea`, `maxLength` 2000, placeholder
  "Anything your reviewer should know [dash] where to look, what's demoable."
- `Confirm submission`, or `Submitting…` while pending.

### The server action

`submitProjectAction` in `app/actions/submissions.ts`. In order:

1. `getCurrentUser()`, redirect to sign-in if absent.
2. **Rate limit.** `rateLimitIdentifier("user:<id>", RATE_LIMITS.submit)`.
   10 per hour, keyed on the user id rather than the IP. Refusal:
   "Too many attempts. Try again later."
3. Zod: `projectId` min 1 ("Choose a project to submit.") and `noteForReviewer`
   trimmed, max 2000 ("Note to reviewer is too long (maximum 2000
   characters)").
4. Load the project scoped to `userId`. Refusal: "Project not found."
5. **Completeness.** Missing description, code URL, demo URL, Hackatime link, or
   (in production, with Ari on) a thumbnail, joined with commas:
   "Add <list> before submitting."
6. **Identity**, only when Ari is on: email and Slack id. "Add your email and
   your linked Slack account to your profile before submitting."
7. **Hackatime.** `getLinkedAccount` then `fetchTrackedTime` for the linked
   projects since `YSWS_START_DATE`. This is outside the locks, on purpose. A
   missing account gives "Link your Hackatime account before submitting."; a
   project with a non-finite or negative total gives "Couldn't verify Hackatime
   hours. Try again later."
8. **Double dip.** `findDoubleDip` records `doubleDipYsws`, `doubleDipMatchedOn`
   and `doubleDipCheckedAt` on the project. Recorded for admins, never used to
   block. R14's gate is at push time.
9. **The transaction**, `ReadCommitted`: `lockSubmissionUser`, then
   `SELECT id FROM "Project" ... FOR UPDATE`, then re-read the project and user
   and refuse if the linked projects or the Hackatime uid moved underneath the
   snapshot ("Your project or Hackatime link changed. Refresh and submit
   again.") or if a required field went missing ("Complete your project and
   profile before submitting."). Then `assertSubmissionCanBeCreated`, then
   create the row with `hackatimeHours` rounded to two decimals.
10. **Forward to Ari**, if enabled. A `flaggedAt` project is recorded but held:
    "Submitted and queued. An admin is reviewing this project, so it hasn't been
    forwarded for review yet." Then `sendSubmissionToAri`.
11. `revalidatePath("/me")` and `revalidatePath("/me/leaderboard")`.

### The Hackatime source snapshot

Three columns on `Submission`, written together and never edited afterwards:

| Column | Value |
| --- | --- |
| `hackatimeSourceUid` | the linked account's uid |
| `hackatimeSourceProjects` | the project's linked names, deduped and sorted |
| `hackatimeSourceStartDate` | `YSWS_START_DATE`, `2026-09-01` by default |

That triple is what makes the record auditable: the reviewer's hours are judged
against an immutable statement of what was being tracked, from when, for whom.
`sendSubmissionToAri` refuses any legacy submission that has none of the three
("An admin must verify this legacy submission's original Hackatime source
before sending.").

### What goes to Ari

`sendSubmissionToAri` in `lib/ari.ts` builds one payload for
`client.ships.create`:

- `external_id` the `Submission` id, so a retry is an update rather than a
  second ship
- `title`, `description`
- `maker`: `email`, `name`, `slack_id`, `hackatime_id`, and `program_hours`
- `repo_url`, `demo_url`, `thumbnail_url`
- `hackatime_projects` from the snapshot
- `evidence`: `["commits"]`, or `["commits", "devlog"]` when journals are
  attached, with `journals` alongside
- `shipped_at`
- `meta`: `note_for_reviewer` and `ai_declaration` each sliced to 500, plus
  `lapse_links` and `journals_note` when they exist
- on an update, `is_update: true` and a fixed `update_message`

Two behaviours worth knowing. `program_hours` is our snapshot capped at 1000 and
rounded to one decimal, and it is not what credits are awarded on; the webhook
awards on the reviewer's `approved_hours` (`docs/API.md`). And a journal
rejection is retried once without the journals, with the reason written into
`meta.journals_note`, so a bad devlog cannot block the whole ship.

### Every outcome the maker can be shown

| Outcome | Where it appears |
| --- | --- |
| "Too many attempts. Try again later." | dialog |
| "Choose a project to submit." | dialog |
| "Note to reviewer is too long (maximum 2000 characters)" | dialog |
| "Project not found." | dialog |
| "Add <missing list> before submitting." | dialog |
| "Add your email and your linked Slack account to your profile before submitting." | dialog |
| "Link your Hackatime account before submitting." | dialog |
| "Couldn't verify Hackatime hours. Try again later." | dialog |
| "Your project or Hackatime link changed. Refresh and submit again." | dialog |
| "Complete your project and profile before submitting." | dialog |
| "Couldn't save your submission. Try again." | dialog |
| "Saved, but it hasn't gone out for review yet [dash] nothing is lost. Try again from your project card in a moment." | dialog, and persists as `ariSendError` |
| "Couldn't submit. Check your connection and try again." | dialog, thrown client-side |
| "Submitted and queued. An admin is reviewing this project, so it hasn't been forwarded for review yet." | receipt |
| "Submitted. Ari is now reviewing your project." | receipt |
| "Submitted. Your project is now in the gallery." | receipt, Ari disabled |

**A defect in one of those strings.** The Ari hand-off refusal tells the maker
to "Try again from your project card in a moment". The retry is not on the card.
Commit `aa50c2e` moved it into the page-level envelope's sheet, so the copy now
points at a place the affordance left. Everything else about that path is
consistent.

### What the maker reads when a send fails

The action's own error is generic on purpose. `sent.error` is an upstream string
and goes to `logger.warn`, never into maker copy. What the maker reads later is
`Submission.ariSendError`, which is written by `fail()` inside `lib/ari.ts` and
is deliberately real reason text: "Link your Slack account and email before
submitting.", "Add a code URL and demo URL before submitting.", "Add a
thumbnail image before submitting.", and Ari's own refusal rendered by
`describeSendFailure` as `Ari rejected this ship: <code> (<field>) (HTTP
<status>).`, capped at 300 characters. Commit `d501e2d` audited every refusal a
maker can see and found none that leak anything.

## Read a decision

Ari reviews out of band and POSTs to `/api/webhooks/ari`, covered in
`docs/API.md`. What lands on the maker's side:

- `submissionStatus` becomes `ACCEPTED`, `REJECTED` or stays `SUBMITTED`.
- `ariDecision` distinguishes a flat rejection from changes requested.
- `reviewReason` holds the reviewer's own words.
- `hackatimeHours` becomes the approved figure, not ours.
- `unifiedError` may be set on an approval whose push to Unified was refused.

Three places say so, on purpose:

1. **The status badge** in the ticket's corner row. Wording, weight and colour
   all come from `noticeModel.ts` (`Approved`, `In review`, `Rejected`,
   `Changes requested`) because the page envelope headlines its entries with the
   same string. Derived twice they would drift, and a maker would read
   "Rejected" on the card and "Changes requested" in the mail for one
   submission.
2. **`.boarding-awaiting`**, inline on the card, and only for `REJECTED`:
   "the reviewer came back on this [dash] their note is in the messages". It
   clears itself, because resubmitting moves the latest submission back to
   `SUBMITTED`.
3. **The page banner** on `/me`, one line, naming the projects rather than
   counting: "One decision waiting" with "`<title>` came back from the reviewer.
   Their note is on the ticket [dash] have a read."

The reviewer's words themselves are in the envelope's sheet, under
"`<Outcome>` [dash] what the reviewer wrote", followed by the next step:
"Your hours for it are credited [dash] you can spend them in the shop." for an
approval, and "Change whatever you want and send the project again, or ask us
about it." for anything else. R10 is why a decision with no note is still filed
at all: it prints "`<Outcome>` [dash] no note left", because a maker handed a
decision and no words has been handed nothing.

## Retry a failed send

`retryAriSendAction` shares `RATE_LIMITS.submit` with the submit action, so the
two together get 10 attempts an hour per user. It refuses unless there is a
`SUBMITTED` submission for that project ("No pending submission found."), then
calls the same `sendSubmissionToAri`.

Outcomes: "Ari review is not enabled.", "Too many attempts. Try again later.",
"Missing project.", "No pending submission found.", "Still couldn't send that
one. Nothing is lost [dash] try again in a moment.", and on success either "Sent
your updated details to Ari." or "Sent to Ari. Review is underway." The client
adds "Couldn't reach the server. Try again in a moment." if the action throws.

A successful retry clears `ariSendError` on the server. The sheet therefore
substitutes a receipt for the fault it cleared rather than emptying itself
mid-read. That receipt is client state and only exists in the envelope, which is
why `withRetryReceipt` also handles the case of it being the only thing left.

## Spend credits

`/me/shop` shows `{balance} credits` from `getBalance`, a grid of active items,
and any passport orders with a Track link to `/track/<token>`. The buy control is
`BuyItemForm`: a quantity `<select>` capped at 5, and a button reading "Buy for
N credits". It is disabled, with the reason printed underneath, when out of
stock ("`<item>` is out of stock."), at the per-user cap ("You've reached the
limit for `<item>`."), short on credits ("You need N more credits."), or when a
passport is already on the way ("You already have a passport on the way.").

`buyShopItemAction` and `buyItemInTx` are covered in `docs/PAGES.md`. The part
that matters here: the quantity control is a native `<select name="quantity">`
and not the shadcn Select, because the value is posted to a server action and a
custom combobox would change what gets submitted.

## Check the leaderboard

`/me/leaderboard` shows "Journal at least 1h a day to keep your streak alive.
Consecutive days, most recent first." `STREAK_DAY_SECONDS` is 3600 and day keys
are UTC. The maker's own row, when it is not zero, reads `You're on a N day
streak · best M`.

The last published raffle draw is at the top, with the winner's real streak so
a zero-streak win does not read as a 1-day streak: "no active streak" or
"N-day streak", plus the publication date. `getPublishedHistory` is no longer
awaited here; it was a wasted round trip on every view.

## Notifications

This changed twice in one day and the reasoning matters more than the shape.

### One page-level envelope, not one per card

`8614798` put an envelope in each card's corner row. `aa50c2e` replaced it with
one button at the top-right of `/me`.

The per-card version put a 44px target in every flagged card and asked the maker
to sweep four stamps to learn whether anything had landed. The page already
holds every project's data in one place, so the whole set costs one pass and no
extra queries, and grouping by project answers "which ticket is this about" with
a heading instead of an ordering somebody has to remember.

### The submit receipt stays on the card

This is the half that deliberately does not move, and the envelope is otherwise
the obvious home for it.

A receipt is the answer to a click the maker made on this card seconds ago.
Filing it in a mailbox means the maker who just submitted sees their card
unchanged: no receipt on it, nothing new in the corner, because the corner they
would have looked at is on a different card or on the page, which they are not
looking at because they are looking at the dialog they just confirmed in. That
is a maker being told, by the absence of any change, that the submission may as
well not have happened. The same reasoning covers `cutError`.

So `SubmitReceipt` prints in the dialog the submit was made from, replacing the
form, with `Done` as the way out, and the page envelope is not involved.

The split underneath it is not a convenience, because the two halves have
different lifetimes. A server-derived notice is true whether or not anybody is
looking, so it can be collected for every project at once and would be identical
on the next page load. A receipt is true only for the few seconds after one
person's click, belongs to one card, and would be actively misleading to anyone
else reading the same list. `noticeModel.ts` holds only the first kind, and a
test asserts the model cannot produce `cut-ok`, `cut-error` or `retry-ok`.

### The reviewer's note is ordinary text

It was a CSS tooltip: `content: attr(data-tip)` on `:hover` / `:focus-visible`
only, `max-width: min(260px, 70vw)`, against a field that holds 2000
characters. So it never fired on touch, it was capped at about a fifth of a
phone screen for a note that could be twenty times that, and CSS-generated
content is not reliably announced. `DECISIONS.md` D1.14 records the decision.

It is now a `<div>` inside `.boarding-review-note`: `white-space: pre-wrap` so
the reviewer's own line breaks survive, `overflow-wrap: anywhere` so a pasted URL
cannot widen the sheet, and no truncation of any kind. A clipped reason is the
failure R10 is written about, and a test greps the stylesheet to make sure no
`.boarding-notif*` rule has `line-clamp`, `text-overflow` or `overflow: hidden`.

### The role="status" split

Two live regions on `/me`, both empty on mount:

- `ProjectCard` has one, carrying `[cutError, cutOk]`. Nothing else on the card
  speaks.
- `MessageEnvelope` has one, carrying the retry result's error.

Server-derived notices are **not** in either. They were `role="alert"` blocks in
the card's flow, which never announced reliably to begin with: a live region
populated in the server's first paint is silent anyway. What replaces them is
carried by the envelope button's accessible name instead, which a screen-reader
user reaches by tab or rotor without anything interrupting them. The regions
that remain are empty on first paint and filled once an action the maker took has
resolved, which is the case that does announce, at the same moment the old alert
did. Both are already component state, so this needed no new state and no
`setState` in an effect, which the repo's lint rule rejects anyway.

### The accessible name enumerates

`noticeSummary()` builds the button's `aria-label`. It counts, then lists, and
attributes each headline to its project. "3 messages" tells a screen-reader user
that a control exists and nothing about what is behind it, and this sheet's whole
failure mode is a maker not learning that a decision landed. The rendered
example, including the separator characters, is pinned at
`ProjectCard.test.tsx:112`.

The visible count is `aria-hidden`, because the label already says it. The
number is not just a dot: one from three is the difference between "something
happened" and "several things need me".

The retry names its project for the same reason the sheet groups by project: a
button reading only "Retry sending to Ari" would not say which ticket it is
about. Its pending state says "Sending `<title>` to Ari…".

The envelope renders nothing at all when there is nothing to say. Not a disabled
stamp: a maker with no messages should not have a control to wonder about.

## A card's height may not depend on what the server said

The blocks used to grow with whatever string arrived, so two cards in the same
list came out different heights for the same project. Measured at 390px in
`8614798`: a draft with a four-line Ari error was 364px against 228px quiet; an
approved card with three messages and a 289-character note was 714px against
200px.

This is now true **by construction**, not by CSS discipline. Nothing in a card
reads a notice any more, not even a count. The affordance moved a page away, so
the card's markup does not vary with its message count at all. The per-card
`NoticeList` is gone and so are the negative block margins that used to bleed a
44px target into the padding.

The tests say so three ways:

- `flow()` slices the card's content block and asserts it is byte-identical for
  zero, one and three messages, on an `ACCEPTED` card and on a `DRAFT` that has
  no badge row at all.
- It asserts the server strings are absent from the card markup, both the
  fault text and the note.
- It asserts the CSS has no per-card envelope selectors left, so the property
  cannot be reintroduced by a style change.

**Scope, so nobody over-reads the claim.** The property is about notices. The
title still wraps and the description is still server text, bounded by a
three-line `-webkit-line-clamp` (`.boarding-description`). Those are the
remaining height variables and they are bounded by construction rather than by
this rule.

**`.boarding-awaiting` is the one deliberate exception.** It is a fixed sentence,
so it cannot grow with a reason string, and it is the strongest signal on the
card: words in the ticket's own ink saying a decision landed, readable without a
tap. With the envelope moved to the page, this line is now the only thing on the
card that says so. The asymmetry is lopsided: keeping it costs a constant 34px,
hiding it costs makers their decisions. R11 names what that costs by heart, a
maker who cannot tell a decision landed ends up DMing the orgs. A test pins its
markup byte-identical for a two-character reason and a 1,150-character one, so
swapping the fixed sentence for the reason text fails loudly.

## Accessibility, with the measurements

**Touch target.** The envelope button is 44 by 44. Inside it a 30px stamp holds
a 26px glyph. The differences are the point: the thing the maker aims at is
bigger than the thing they see. `ProjectCard.test.tsx` pins the 44.

**Focus ring.** `3px solid var(--govuk-focus)` plus
`box-shadow: 0 0 0 2px var(--govuk-black)`, at `outline-offset: 2px`. Yellow
alone on the white `/me` ground is 1.35:1 and WCAG 2.4.11 wants 3:1, so the
black edge carries it and the pair is the indicator. It is restated rather than
inherited because `message-envelope.css` is imported unlayered and outranks the
`@layer base` rule in `globals.css`, and because the ring has to be drawn around
the whole 44px target rather than the 30px stamp inside it. `globals.css:1598`
records the same complaint on the cream sheet, where the yellow measures
1.27:1.

The ticket's own controls use a different, inward ring:
`outline: 3px solid var(--color-pix-purple)` at `outline-offset: -3px`, which is
`#006b3f` and 4.99:1 on the ticket paper.

**No tone on the glyph.** The envelope icon's two paths carry
`fill="#343C54"` literally, so a `color` rule has nothing to reach. There was a
red variant that never rendered. Recolouring would need `currentColor` on both
paths, which would give up the 0.4 opacity on the lower path that makes it read
as an envelope. The honest statement is that the glyph does not change colour,
and the count badge below it is what carries "something failed".

**The count badge.** Punched over the stamp's corner like a cancellation mark,
`--govuk-green` when the worst of it is a decision and `#a12622` when something
failed, with a `--govuk-white` ring so it reads as punched out of the white
page ground rather than as a printing fault.

**The dialog contract.** `TicketDialog` owns the full modal contract, because
`aria-modal="true"` is only true if focus cannot physically leave either: focus
moves in on open, Tab cycles inside, Escape closes, and focus returns to whatever
opened it. It falls back to the panel itself when nothing inside is focusable,
which is why the panel carries `tabIndex={-1}`. The portal target stays with the
caller. `useModalFocus` is the same contract for modals that draw a different
surface, and nothing currently imports it.

**`project` versus `paper`.** `project` is the standard receipt: cream paper,
wide, its own title row and close button, used by New project, Submit and Edit.
`paper` is the build-log sheet, which draws its own header and no close button.
`TicketDialog.test.tsx` pins that the paper variant has no `gl-modal--ticket`
and no `aria-label="Close"`, so the two cannot converge.

**Where the fixtures live.** `ProjectCard.test.tsx` has no DOM, no happy-dom and
no testing-library, because the repo has never had one and adding one is not a
thing a UI change should do. The sheet, which only exists behind a click, is
rendered through its own exported pieces (`MessageList`), and the retry is
walked off the React tree rather than clicked, which is enough because the value
that matters is the `projectId` `retryAriSendAction` reads back out of its
`FormData`.

## The ticket visual language

The boarding-pass metaphor arrived in `22d8e34`, "update(project-cards): reworked
to look like boarding pass". A project is a travel coupon: printed paper, a
perforation you tear to submit, a barcode along the foot, a printed label, and a
decision stamped in the corner.

Three custom properties, declared on `.boarding-pass`, do all the colouring:

| Property | Value | On paper |
| --- | --- | --- |
| `--ticket-paper` | `#e8dfcc` | the ground |
| `--ticket-text` | `#241a0e` | 12.90:1 |
| `--ticket-muted` | `#6b5d4a` | 4.82:1 |

**These are drift.** `docs/DESIGN.md` says there is one palette, it lives in
`app/globals.css` under `--govuk-*`, and "if a screen needs a colour that is not
here, that is the finding to report, not a new hex to invent". The `--ticket-*`
family is a third naming system alongside `--color-pix-*` and `--rw-*`, and
DESIGN.md's drift table does not enumerate it. The schedule is DESIGN.md's: the
`--color-pix-*` names resolve onto GOV.UK today and should be renamed at their
call sites, and `app/(site)/me/skin/` and `rework.css` are retired rather than
repaired. When the ticket moves it needs a `--govuk-*` name, not a third family.

Colours that are load bearing for contrast, measured:

| Pair | Ratio |
| --- | --- |
| `--ticket-text` on the receipt cream `#fffbf1` | 16.53 |
| `--ticket-muted` on the receipt cream | 6.18 |
| alert red `#a12622` on the receipt cream | 7.22 |
| alert red `#a12622` on the ticket paper | 5.63 |
| count text on `--govuk-green` | 6.40 |
| count text on the alert red badge | 7.46 |
| `#343C54` envelope ink on the white page ground | 10.94 |
| `--govuk-green` on the ticket paper | 4.99 |

Other structural values worth knowing: a two-column grid of `minmax(0, 1fr)`
and a fixed 76px stub (62px under 400px), a 228px stub minimum, a three-line
description clamp, and a barcode seeded from the project id by FNV-1a then a
small LCG so a project always draws the same bars. The barcode is decorative
and `aria-hidden`; it encodes nothing a scanner could read, and it is modelled on
Code 128 only for the irregular rhythm (bars 1 to 4 modules against a
single-module gap, with the first and last standing in for the start and stop
guards). `Math.random()` would reshuffle it on every render, so the LCG is
deterministic on purpose.

There is deliberately no vertical, clipped "reason" run on the stub. That
styling existed for exactly this note, 76px wide with `white-space: nowrap` and
`max-height: 7.5rem` faded out with a mask, and a 76px column has to clip or
overflow. A rejection whose reason is cut off is the failure R10 is written
about.

## Known seams

### `app/(site)/me/skin/` and `lib/pixel/`

Being retired. `docs/DESIGN.md` puts them under "things that are not part of the
product" and `docs/LIB-SUBDIRS.md` has the module-by-module dependency map and
the removal order. Do not polish them and do not add to them.

Two corrections to what is usually said about the state of it, both checked
against the tree:

- **Nothing under `lib/pixel/` is unreferenced.** All six modules have a static
  importer. The two genuinely dead ones are `PixelBlast.ts` and `pixelTrail.ts`,
  and they are dead because `app/components/LandingPixelBackground.tsx`,
  `FooterDither.tsx` and `PixelTrail.tsx` are not imported by anything in `app/`.
  They are not what `skin/` depends on.
- **`ditherBand.ts` is dead at runtime, not dead by reference.**
  `app/(site)/me/skin/DitherBand.tsx` imports it and `GliderHero.tsx` renders
  `DitherBand`, but the render is `{dither && <DitherBand tone={tone} />}` and
  `MeBackdrop` hard-codes `dither={false}`. The module is still bundled and
  typechecked. `gliderSim.ts` and `dither.ts` are both genuinely in use on `/me`.

Two other facts about the seam:

- **`MeBackdrop` does not persist across all four tabs.** The deleted comment on
  it claimed the hero mounts once and Shop, Leaderboard and Journal share `/me`'s
  background. `PLAIN_BACKDROP` is `["/me/shop", "/me/leaderboard"]`, so those two
  take the plain white branch and the hero unmounts there. Journal keeps it.
- **`useModalFocus.ts` inside `/me` has no importer.** It duplicates what
  `TicketDialog` does inline.

### Removing it changes `layout.tsx`, not just appearance

This is the part that is easy to get wrong. `app/(site)/me/layout.tsx` is:

```
<div className="-mt-[var(--site-header-h,48px)] min-h-full bg-white">
  <MeBackdrop className="px-4 pt-24 sm:px-10 md:px-24 lg:px-40 md:pt-28">
```

The horizontal and top padding comes from `layout.tsx` and is applied to
whatever `MeBackdrop` renders, so it survives. The **bottom** padding does not:
`GliderHero` sets `paddingBottom` inline to `2.5rem` when `dither` is false, and
the plain branch in `MeBackdrop` sets none. Retiring the treatment therefore
costs `/me` its 40px bottom padding unless it is added to `layout.tsx` or to the
plain branch.

`data-glider-hero` also disappears with the section, and that is the attribute
`PixelTrail` reads to pick its colour. Harmless today because `PixelTrail` is
already dead, and it fails silently rather than erroring if that ever changes.

Once `MeBackdrop` always takes the plain branch, the order is:

1. Delete `app/components/LandingPixelBackground.tsx`, `FooterDither.tsx` and
   `PixelTrail.tsx`, then `lib/pixel/PixelBlast.ts` and `lib/pixel/pixelTrail.ts`
   outright. `three` and `postprocessing` then have no importer and can come out
   of `package.json`.
2. Delete `app/(site)/me/skin/DitherBand.tsx` and `lib/pixel/ditherBand.ts`,
   along with the `dither` prop on `GliderHero`, which is the only reason the
   `dither={true}` branch exists.
3. Delete `app/(site)/me/skin/GliderHero.tsx` and `lib/pixel/gliderSim.ts`, then
   collapse `MeBackdrop` into the plain section.
4. Only then `lib/pixel/dither.ts` and `greeting.ts`. Both are in use: `dither.ts`
   is `PixelButton`'s shuffle and `PixelButton` is used by six files under
   `/me/`, and `greeting.ts` is the `/me` heading. `PixelButton` has to become
   an ordinary button first, which is a design change and not a deletion.

Step 4 is where this stops being mechanical.

## Tests worth knowing about

`ProjectCard.test.tsx` and `TicketDialog.test.tsx` are 41 tests and 168
assertions, all passing. They encode the invariants above. The ones whose names
do not give them away:

- **The card-height property**, three assertions, described above. The one to
  read first is "keeps every server string out of the card": both strings are
  long enough that if either were in the flow the card would be visibly taller,
  and it fails the moment one is put back.
- **"keeps the height claim honest in CSS, not just in markup"** greps
  `boarding-pass.css` for the per-card envelope selectors, and greps every
  `.boarding-notif*` rule for `line-clamp`, `text-overflow` and `overflow:
  hidden`. R10's original fix survives a CSS change, not just a markup change.
- **"gives the envelope a 44px target and the focus ring globals.css already
  uses"** reads `message-envelope.css` as text. It is the only test in the repo
  that asserts a measurement out of a stylesheet rather than out of a render.
- **"holds no transient state at all"** is the load-bearing property of the
  server/client split. A model that collected receipts on the server would
  either be empty on the next page load, or would need the click's context
  passed into a pure function, which is the coupling being avoided.
- **"orders faults before the decision"** pins `["ari-send", "unified",
  "review"]`, which is the order a maker would act on.
- **"marks only the Ari fault retryable"** encodes `d501e2d`'s reasoning: every
  Unified refusal is a data or Airtable-side problem and would fail identically
  on a resend.
- **"prints a refused Unified push beside the reassurance that credits are
  safe"** pins the copy that leads with what the maker would otherwise worry
  about.

Expected strings in the suite are deliberately apostrophe-free, because React
escapes `'` to `&#x27;` in the markup and the suite has no DOM to read
`textContent` from. A contraction in an expected string would be a false
failure.

## Before you commit

```
bunx tsc --noEmit
bun run lint
bun test --timeout 20000
bun run build
```

Once, after the work. Not after each edit.