# Ari, Airtable and the Unified push

This is the part of Embassy that pays makers and hands work to other people's
systems. A mistake here either costs somebody their credits or puts a fine-sized
row in front of a spot-checker, so this file records what the code is doing and
why, verified against the code rather than against what the comments used to
say.

Three systems, all Airtable-adjacent, easy to confuse:

- **Ari** is the reviewer of record. We send it a "ship" and it sends back signed
  webhooks carrying the decision. Code: `lib/ari.ts`, `lib/ari-journals.ts`,
  `app/api/webhooks/ari/route.ts`.
- **The Unified handoff** writes ACCEPTED finals into the *YSWS Project
  Submission* table of the ops Airtable base. A human-run Airtable automation
  then forwards them into the Unified YSWS database. Embassy never ticks the
  Submit checkbox and never writes a bridge-owned column. Code:
  `lib/unified.ts`.
- **The operational mirror** is a different Airtable base again, copying our
  Postgres tables so operators can query them. It has its own PII policy and no
  relationship to the ops table. Code: `lib/airtable.ts`,
  `lib/airtable-sync.ts`.

---

## Sending a ship to Ari

Ari has to be configured before anything happens at all: `FEATURE_ARI` plus
`ARI_PROGRAM_ID`, `ARI_SIGNING_SECRET` and `ARI_WEBHOOK_SECRET`. Any one missing
and `isAriEnabled()` is false and the whole path is inert.

`sendSubmissionToAri` then refuses a ship for any of these reasons, each of which
writes `Submission.ariSendError` (or, for the flag, does not, see below):

| Refusal | Why |
| --- | --- |
| Project is flagged | Held, not failed. The row stays SUBMITTED and undecided until the flag clears. Checked inside the send rather than at the call site, so submit, manual retry and the hourly `sync:ari` cron all respect a hold. |
| Maker has no email or no Slack id | Ari requires both on the payload. Email doubles as the maker identifier Ari reviews against. |
| No code URL, no demo URL or no thumbnail | Ari requires all three. Outside production a missing thumbnail falls back to a GitHub avatar URL so dev is not blocked. In production it is a refusal. |
| Legacy submission with no verified Hackatime source | Needs uid, at least one project name and a start date. An admin has to verify what the original submission claimed. |
| Status is not SUBMITTED, or credits are already awarded | The award is the payout. Nothing re-sent past it. |

Updates (a ship Ari already holds) are only allowed while Ari's phase is still
pending, or when Ari has withdrawn or reverted it. Pending phases are
`processing`, `fraud_review`, `review`, `under_review` and `second_pass`, and an
unrecognised phase counts as pending, so a new phase Ari invents does not
accidentally lock makers out of correcting their work.

Before an update goes out, the live status is read. If Ari says `withdrawn`,
`reverted`, `not_found` or `not_queued`, the ship is gone on Ari's side, so the
stored ids are cleared and the submission is sent fresh instead of as a
correction. A network error on that status read does not block the send.

### What a ship requires

Built in `lib/ari.ts`:

- `external_id` is `Submission.id`, which is what makes a re-send an update
  rather than a second ship.
- `title`, and `description` from the submission, falling back to the project
  description and then the title, because Ari rejects a blank description.
- `maker.email`, `maker.slack_id`, `maker.hackatime_id` from the submission's
  **source** snapshot, and `maker.program_hours` for the remainder of the
  recorded total that no journal minutes cover (rounded to two decimals, capped
  at 1000, which is Ari's own ceiling). Ari settles its time sources additively,
  so journal slices of the same total must not be counted twice.
- `maker.name` is `User.displayName` or the email. **Never `User.name`**, which
  may hold a legal name. Ari is a third party and the email is already in the
  payload as the identifier a reviewer needs.
- `repo_url`, `demo_url`, `thumbnail_url`.
- `hackatime_projects` is the submission's snapshot, not the project's current
  links. Renaming a Hackatime project after submitting must not silently change
  what was claimed for the award.
- `shipped_at` is `Submission.createdAt`.
- `meta`: `note_for_reviewer` and `ai_declaration` truncated to 500 chars, and
  `journals_note` when anything was dropped.

### The `evidence` list

Ari's SDK pre-flight accepts exactly three evidence kinds: `commits`, `elapsed`
and `devlog`. Anything else throws before the request is sent.

We send `commits` on every ship, because a repository proves that. We add
`devlog` only when journal entries actually went out. Ari drops evidence kinds it
does not recognise and counts only the accepted ones, so claiming `devlog` on a
ship carrying no journals would send a reviewer hunting for write-ups that are
not there. `elapsed` is never sent: it means elapsed-time tracking, and
Hackatime time reaches Ari through `hackatime_projects`.

If the journals are later stripped by the retry below, the `devlog` claim goes
with them, for the same reason.

### The journals

`lib/ari-journals.ts` is a pure mapping with no Prisma, no secret and no network,
so every rule about what a reviewer sees can be tested directly.

The query reads up to 400 journal rows newest-first. That window bounds the
database read; the mapping applies the real 200 cap itself, to the most recent
entries. Reading 400 oldest and trimming afterwards would throw away the newest
work, which is the opposite of what the cap is for.

Every rule is a **refusal**, never a repair. A submitted-but-invalid record is
our liability and the reviewer is the only person who can decide what a block of
work was worth, so where we cannot honestly describe an entry we leave it out
and count it rather than sending a number that reads as true and is not.

| Skip reason | Condition |
| --- | --- |
| `other_project` | `projectId` is not this project's. A null projectId lands here too. |
| `other_user` | `userId` is not the submitting maker's. `JournalEntry.userId` is a separate column with no database constraint tying it to `Project.userId`, so both halves of the scope check are load-bearing. Checking only the project is not enough to stop a stranger's words riding along. |
| `bad_date` | `entryDate` will not parse. |
| `blank_text` | Title and body both blank. Sent as an empty string this is a 422 on `journals.text` for the whole ship. |
| `over_limit` | Beyond the 200 most recent. Counted as it goes, so the figure says exactly how many the cap discarded. |

There is deliberately no duration filter. `capturedSeconds` is accepted but
ignored: since every entry goes out with `minutes: 0`, a null, negative or huge
measurement changes nothing, and dropping an entry over its duration would hide
a maker's words from the reviewer for no reason.

The 200 kept are the most recent by `entryDate`, ties broken on `id` so a retry
of the same ship shows the same set. Ordering by `capturedSeconds` was the other
candidate and it is the wrong one: it selects by hours claimed, so the entries on
display would be the ones that move the money and the set would change as
Hackatime totals move. Output is sorted oldest first, because a build log reads
forwards.

Each entry is sent as `at`, `minutes: 0`, `text` and `markdown`. Journals are
evidence, not time claims: every entry carries zero minutes, because sending
journal slices of the same Hackatime total made Ari add `program_hours` and the
journal minutes together (e.g. a 2h38 ship reading as 4h41 captured). The real
total travels exactly once via `maker.program_hours`, any unclaimed-bucket
journal minutes, and `hackatime_projects`.
`minutes: 0` rather than no duration at all because Ari's SDK rejects a journal
with no duration. Never `hours`: the SDK types minutes and hours as a union of
one. Never `email`: that field is for collaborative projects and must match a
collaborator on the ship, which a solo submission has none of.

Text is clipped at 10000 characters with a visible `[truncated]` marker, sized so
head plus marker never exceeds the cap. The clip drops a trailing lone surrogate
so it cannot split an emoji.

Omitted entries are never silent. `skippedSummary` produces
`sent 47 of 52 journal entries; omitted other_project=1, bad_date=4` into
`meta.journals_note`. A gap a reviewer cannot see is a gap they cannot act on, and
a partial set reading as "this is everything the maker wrote" is its own failure.

### Failing open on the journals alone

If Ari rejects with 422 / `invalid_payload` and names a field beginning
`journals`, we retry **once** with the journals removed, the `devlog` claim
removed with them, and the reason appended to `journals_note`.

The mapping is meant to make this unreachable: it guarantees a valid date, a
duration in range, non-blank text and at most 200 entries, so the SDK's own
pre-flight should pass. A journals rejection therefore means Ari's contract
moved under us, and the repository, demo, images and Hackatime source are all
still perfectly reviewable. Refusing the whole ship over an enrichment we added
is the maker paying for our bug.

Any other field error fails the ship and is recorded. Retrying it into a
different, weaker payload would hide a real problem. The retry is exactly once,
never a loop.

`ariSendError` is read by an admin and shown to the maker, so `describeSendFailure`
names the offending field, the code, the HTTP status, and for a journals
rejection says the rest of the ship went. A refusal a maker cannot act on is a
dead end.

Withdrawing calls `ships.withdraw` and swallows `not_queued`, which just means
there was nothing to withdraw.

---

## The webhook

Route: `app/api/webhooks/ari/route.ts`. Server-only, it holds
`ARI_WEBHOOK_SECRET`.

**Freshness window: 300 seconds, enforced inside the SDK.** The Ari SDK's
`verifyWebhook` reads `X-Ari-Timestamp`, requires digits, and rejects with
`stale_timestamp` when `abs(now - timestamp)` exceeds `tolerance_seconds`, which
defaults to 300. Our route passes no tolerance, so the default applies, and it
relies on the SDK for the check rather than adding a second one. If the window
ever needs widening, widen it in the SDK config, not here, or we will have two
clocks disagreeing.

A missing or bad signature is a 400 before `on_event` runs, so nothing in our
handler sees an unauthenticated event.

The body is capped at 256 KiB. The SDK buffers the whole request with
`arrayBuffer()` before it verifies anything, and Next route handlers have no
`bodySizeLimit`, so without the cap an unauthenticated caller could force the
allocation on every replica ahead of the HMAC check. This bounds bytes buffered.
It does not move verification earlier: the SDK still signs over exactly the
bytes we read, which is why we hand it a fresh `Request` carrying the bounded
body rather than the original stream.

The route is rate limited and returns 503 when Ari is not configured.

**Idempotency.** One row per delivery id goes into `ariWebhookDelivery` with
`skipDuplicates`, inside the same transaction as everything else. A repeat of a
delivery id is a total no-op before the switch runs, so a redelivered approval
produces no audit row and moves no credits. That is deliberate: Ari retries
deliveries routinely and a retry must stay completely silent.

**Lock order.** The User row is locked first, then any source locks. The journal
writer takes the same order. Change one without the other and the two deadlock.

### Persisting what the reviewer wrote

Ari's review event carries a `justification` block, and until now we read one
field out of it (`deflation_reason`). Two more are stored on the submission,
both nullable, both written from the review event:

| Column | From | Why we keep it |
| --- | --- | --- |
| `ariTechnicalFeatures` | `review.justification.technical_features` | The reviewer's own words for `Justification - Specific Technical Features`, the column the Unified push used to leave empty and now refuses to leave empty. |
| `ariHackatimeProjects` | `review.justification.hackatime_projects` | The reviewer's reading of which Hackatime projects back the award. The reviewer's line is preferred over ours, because the reviewer's line is evidence rather than a derivation. Ours, since the per-project ranges landed, is the same shape the base asks for, so the preference is now a choice between two readings of the same work rather than between a good value and a bare name list. |

The other seven keys in that block (`hackatime_user_id`,
`deflation_reason`, `time_evidence`, `supporting_evidence`, `hours_reasoning`,
`additional_justification`, `unified_db_record`) are not stored. Nothing reads
them, and a column nobody reads is a schema promise nobody made. Ari's
`hackatime_user_id` duplicates a value we already require, and
`deflation_reason` is read straight off the event into the deflation audit
detail.

**Recorded on every event that carries a decision**, including an approval for an
already-settled submission and an approval refused for carrying no hours. Both of
those already existed as recovery paths for an approval we mishandled, and an
approval arriving again is the obvious way to collect a justification we never
got. **Not** recorded on `review.reverted` or `review.requeued`: a reset is not a
judgement, and letting one overwrite what a reviewer already wrote is the wrong
way round.

**A blank never overwrites a recorded value.** The mapping omits the key when Ari
sends an empty or whitespace-only string, so a later delivery carrying less than
an earlier one cannot quietly clear the field. Prisma treats an absent key as
"do not touch".

**`SUBMISSION_ACCEPTED` carries `technicalFeaturesCaptured`** in `afterValue`, so
an approval Ari sent with no assessment is visible in `/admin/activity` instead
of surfacing much later as a push refusal nobody can connect back to the review
that caused it.

**Ari's `hackatime_projects` format is unverified.** The SDK types it as a
`string` and says nothing more: `docs/webhooks.md` in the package never mentions
the justification block, and Ari's own docs are behind the Hack Club Auth wall.
The value is stored and written verbatim, on the reading that a reviewer typed it
into a box labelled for this purpose. If it turns out to be a bare
comma-separated list of names, the column loses the date ranges and we should
fall back to our own value. That fallback is cheaper now than it used to be, and
there is a test for it: when the reviewer sent nothing, or sent only whitespace,
the per-project ranges from Hackatime are what ship. Check one real approval
before trusting it.

---

## Credits on approval

The reviewer's figure is the one that gets paid.

Since Ari's 2026-10-05 seconds release: `approved_seconds` (whole seconds) plus
`seconds_breakdown` are the exact figures. `approved_minutes`
(`floor((seconds + 30) / 60)`) and `approved_hours` (minutes / 60, one decimal)
remain as rounded compatibility views. Read seconds first (`seconds / 3600`),
fall back to minutes then hours. SDK `@hackclub/ari@0.1.1` types omit the new
fields.

`approved_hours`, else `approved_minutes / 60`, else nothing at all. `??` is
used throughout, never `||`: automatic Ari decisions arrive with zeroed hours,
and `||` would fall through to our own snapshot and pay out on a decision nobody
earned hours for.

`creditsForHours` is `floor(hours clamped to 0..MAX_REVIEWABLE_HOURS *
CREDITS_PER_HOUR)`, ten credits an hour. The ceiling is not decoration: an
inflated value makes the `creditsBalance` increment throw inside the webhook
transaction, which rolls the delivery receipt back too and leaves Ari retrying
the same approval forever with no terminal state.

### The deflation case

`Submission.hackatimeHours` is Hackatime's cumulative total, snapshotted at
submit time and written verbatim. It is upstream data, not a judgement, and it is
not what the reviewer decided. Ari carries `approved_hours` for exactly this
reconciliation, and `justification.deflation_reason` exists because reviewers
routinely cut a figure down ("35h to 33h: the last two commits are README
edits").

So we pay the approved figure. `ariApprovedHours` records it and stays null when
Ari sent nothing, so it never becomes a second competing source of truth for the
hours. Paying our own un-deflated number would credit effort nobody approved and
then push that inflated number to Unified, where claiming more than was approved
is itself a problem.

A mismatch between the two is **recorded, not thrown**. Throwing rolls back the
delivery receipt, Ari retries on a growing backoff and eventually gives up, and
because the audit write happens after the transaction commits, the throw would
leave no trace at all: a project approved in Ari and absent here, maker holding
no credits and no explanation. The maker-facing note shows both numbers instead,
"1.2h counted (2h tracked)".

A deflation with no `deflation_reason`, or with a blank or whitespace-only one,
is called out to the maker: the note says the reviewer did not say why and to ask
us, and the audit row is tagged `unexplainedDeflation` so an admin can find it
and appeal. Script-driven blanket cuts with a template and no reason are a known
pattern. We do not invent a justification; a fabricated one is the same failure
as a vague one wearing a nicer outfit.

**Ari sends no figure at all, on a submission that HAS been through Ari.** That
is treated as a contract violation and refused. The fallback to `hackatimeHours`
is only sound for a submission that never went to Ari, where our snapshot is the
only hours figure anyone has. Ours is cumulative across everything that maker has
ever built; Ari's is scoped to the ship. On a resubmission the two legitimately
diverge and the fallback silently over-pays.

The refusal leaves status SUBMITTED and `creditsAwarded` null, so a corrected
delivery can still settle it and nothing needs reversing, and writes audit action
`SUBMISSION_APPROVAL_WITHOUT_HOURS` pointing at #hq-ari rather than at the
maker's project. Zero is a figure, not an absence: a reviewer approving zero
hours on an already-sent submission awards 0 rather than tripping this guard.

**A second approval for a settled submission, with a new delivery id.** Nothing
is awarded and nothing is reversed; an award cannot be paid twice. It is not
discarded either: one audit row `SUBMISSION_APPROVAL_ALREADY_SETTLED` plus a
fresh `ariLastSyncAt`, so an admin can find it in `/admin/activity` by action
name, by submission id, or by the words in the description. Deliberately not
written to `ariSendError`, which is the maker-facing "not sent for review"
banner that `sync:ari` retries everything in, and not to `reviewReason`, which is
the note the maker reads. Only `review.reverted` and `review.requeued` may move
an award.

**Rejection and changes** set status REJECTED with `ariPhase: reviewed` and
`ariDecision: changes` or `rejected`. Credits are not touched.

**Reset** (`reverted` or `requeued`) reverses the credits first, then writes the
phase and clears the decision. `reverseSubmissionCredits` never clamps: a balance
may go negative and is meant to. If the source triple is missing, the row is
quarantined to REJECTED with the reason rather than reopened, which stops a
stale approval from settling a replaced attempt.

Where Ari sends no `note_to_maker`, the fallback copy credits the humans rather
than the platform, never invents a reason, and always names a next step. No
turnaround time is promised anywhere in it, because we do not control reviewer
queue depth and will not promise what we cannot commit to.

The audit action on approval is still the generic `SUBMISSION_ACCEPTED`. That
name is load-bearing: the Unified handoff below is gated on that exact string, so
a more specific name would silently stop approved projects from ever reaching
Unified. The deflation detail rides in `afterValue`, where an admin can filter
it. The handoff itself runs after commit and is best-effort: failures land in
`Submission.unifiedError` and never in the award.

---

## Reserving Hackatime time

`lib/submission-accounting.ts`. One stretch of Hackatime time cannot back two
submissions, whatever the projects are called.

For each project name in the source we take `pg_advisory_xact_lock` keyed on
`[uid, name]`, then run the overlap test in SQL (GIN-indexed): any shared project
under the same uid on a live or awarded submission blocks, where live means
SUBMITTED or ACCEPTED, or any row with credits awarded.

The start date is deliberately **not** in the lock key. Hackatime periods are
cumulative, so any two sets of projects under one account overlap in time and a
range comparison would refuse everything.

A second test fails closed on legacy rows. A live or awarded submission from the
same user, or the same Hackatime uid, whose source is missing entirely blocks the
new one. Mutable `Project.hackatimeProjects` links are never used to reconstruct
a legacy source: an admin can rename a project, and reconstructing identity from
something editable would let the same time be claimed twice.

`MAX_PENDING_SUBMISSIONS_PER_USER` is five, checked while holding the user lock,
so N concurrent submits produce at most five rows.

`assertSubmissionCanBeAwarded` runs before any award, inside a user-locked
transaction, and needs the source triple. It is the same condition the push
re-checks, because a push is not an award and the push is what reaches Unified,
where the published rejection for a missing triple is "Required evidence cannot
be located using the information you provided".

---

## The Unified push

`pushFinalSubmission`. Everything below is a refusal. Each one writes its reason
to `Submission.unifiedError` (2000 chars), which is what an admin sees, and
nothing reaches Airtable.

Order matters. The required-field check runs before the duplicate check, so a
malformed submission is rejected on its own merits and the maker is not sent off
to fill an Airtable column for a record that could never go.

1. **Not configured.** No `FEATURE_UNIFIED`, or a missing
   `UNIFIED_AIRTABLE_API_KEY` / `UNIFIED_AIRTABLE_BASE_ID`.
2. **Row missing.**
3. **Status is not ACCEPTED.** Only finals go to the ops table.
4. **Not an Ari approval.** `ariPhase` must be `reviewed` and `ariDecision`
   `approved`. ACCEPTED alone is not a decision: `setSubmissionStatusAction` lets
   an admin write ACCEPTED directly with no Ari decision and no credits, and such
   a row emits a record with blank Override Hours Spent, which is spot-check
   verdict #8. Settling an award is Ari's job, and `scripts/settle-approved.ts`
   refuses unless Ari reports reviewed/approved, so the push mirrors that bar
   exactly. An approval this program did not get from Ari cannot be asserted by
   a flag. Fix: `bun run settle:approved <id>` then re-run the push.
5. **Approved but `creditsAwarded` is null.** The reviewer said yes and our own
   ledger is behind. A different problem from the one above and it gets a
   different message, because it needs the award settled, not a re-review.
6. **Source triple missing.** As above.
6a. **No per-project date range from Hackatime.** The one extra Hackatime call,
    in parallel with the age-override read, when the reviewer sent no line of
    their own. Every way it can come back short is a refusal rather than a
    partial value, and the table below says which. Only reached when the source
    triple is intact, so the uid and start date it needs are already proven
    present.
7. **Decrypt the maker's PII**, then `buildUnifiedFields`, which is pure and
   synchronous and refuses on:
   - **Required fields**, all named at once: email, first and last name,
     birthday, playable URL, code URL, screenshot, description, address line 1,
     city, state, postal code, country.
   - **`isBlank`, not truthiness.** An empty Airtable attachment is `[]`, and `[]`
     is truthy, so a bare `!value` check clears a required check and then ships
     `[]`. The strings `null`, `undefined`, `nan` and `n/a` count as missing too;
     42% of `github_username` values in the live Unified database were the
     literal string `"null"` when this was measured. `NA` is Namibia and is left
     alone, because blanking a real country is worse than accepting one junk
     cell.
   - **URL shape.** Scheme-less URLs get `https://`, surrounding whitespace is
     trimmed. Non-web schemes are refused before normalising, so `file:///...`
     cannot be laundered into something that merely looks like a host. Embedded
     userinfo is refused: `https://user:pass@github.com/x/y` is a valid URL whose
     `hostname` is `github.com`, so a shape check that only looked at the host
     would have written the maker's password into a base shared by every YSWS
     program.
   - **Publicly routable host.** `localhost`, `10/8`, `127/8`, `172.16/12`,
     `192.168/16`, `169.254/16` (cloud metadata), `192.0.0/24`, `198.18/19`,
     multicast and above, `fc00::/7`, `fe80::/10` and CGNAT `100.64/10` are all
     refused. Literals only, no DNS and no fetch. This is not a security control,
     because DNS rebinding beats any such list and nothing server-side fetches
     these URLs, but a record naming `192.168.x.x` is a spot-check rejection
     waiting to happen. A reachability probe would match the rule better and put
     a network round trip on the money path, where a flaky host would refuse a
     perfectly good submission. That trade is logged in OPEN_QUESTIONS.
   - **Identity verified.** `verificationStatus` must be exactly `verified`.
   - **Technical features.** `Justification - Specific Technical Features` is
     written from `Submission.ariTechnicalFeatures`, which is the reviewer's own
     words, recorded at review time from
     `review.justification.technical_features`. Blank refuses, and the refusal
     names the column and the ops base. Nothing is substituted for it. Every
     comparable program puts a reviewer's assessment in that column, one of them
     runs a linter that blocks approval below 40 characters and on the generic
     house phrases, and the documented fines name it. The project description is
     already in the record under `Description`, and repeating it here is the
     "insufficient to justify the claimed hours" answer, so it is not a
     fallback. Consequence worth stating plainly: **until Ari sends this field,
     nothing goes to Unified at all.** A push that used to succeed now refuses,
     which is the intended direction (R1, R13) but it does mean the handoff
     depends on Ari's review form rather than on our data.
   - **Age, in UTC on both sides.** A birthdate arrives as a UTC-midnight `Date`
     or as `"1990-01-01"`, which `new Date` also reads as UTC midnight. Reading
     it back with local getters shifts the day backwards everywhere behind UTC
     and makes the age come out one day small, which silently skips the
     override for a submitter who turns 19 tomorrow.
     Under 13 is refused with no override path, since HCA data is final. That
     floor is our own assumption; the published guidelines state no minimum age,
     and it should be confirmed with HQ rather than described as a downstream
     rule. At 18 or over the push refuses and names `Optional - Override Age
     Justification`. The downstream rule is "over 18 at review" and the
     automation evaluates it when the record is submitted, so someone who is 18
     today is 19 by the time a reviewer opens it and the record would arrive with
     no justification, which is the exact case the rule exists to catch. The
     gate is at 18 for that reason and not 19. There is no Embassy column for
     the override and there must not be one, since it is a reviewer's
     justification made in the ops base, so the refusal names the column instead.
   - **Screenshot.** Must be an https URL on this deployment's own image host
     (`R2_PUBLIC_URL`, or `AUTH_URL` with `/api/images` appended), under one of
     the `UPLOAD_PREFIXES` directories (thumbnails, journals, shop), exactly
     three segments deep, which is the shape the uploader writes. The extension
     has to be a still image because the downstream automation decides the file
     type from the attachment's **own filename**, so the filename we send is the
     check itself: it is the last segment of the object key, and it used to be
     the literal string `"screenshot.png"`, which laundered anything at all.
     Refused by name: gif, mp4, mov, webm, avi, m4v, mkv. Accepted: webp, png,
     jpg, jpeg, avif, heic, heif. An extensionless key is refused rather than
     assumed to be a PNG, and a missing image host is refused because then there
     is no way to tell our upload from anyone's. Note that the project form takes
     the thumbnail as free text and `app/actions/me.ts` accepts any http(s) URL,
     so sharp re-encoding the bytes protects nothing here; this check is the only
     thing between a pasted link and a record.
   - **`yswsEligible`.** An explicit `false` refuses; `null` does not. Two
     organisers confirmed in `#ask-the-ysws-orgs` that both
     `verification_status` and `ysws_eligible` must be true before a maker can be
     shipped anything. We always checked the first and enforced the second by
     nothing, though the field was stored and mirrored so it was visible to an
     admin. `null` means HCA did not send the flag, and refusing on it would let
     an upstream integration change silently stop the whole programme shipping.
     The refusal points at Hack Club Accounts, because that is where the flag
     belongs.
   - **Duplicate.** `Project.doubleDipYsws`, recorded at submit time by
     `findDoubleDip` against the public YSWS feed of approved entries elsewhere,
     matched on normalised code and demo URLs. It is deliberately **not** enforced
     at submit time: a feed outage or a false positive must never stop a
     legitimate submission, and at push time withholding the record costs one
     retry. A duplicate that is not a team project, an update or an approved
     cross-program submission is spot-check verdict #1, and #1 is Rejected rather
     than Needs Changes, the harshest outcome in the table. The refusal names
     `Optional - Override Duplicate Justification`.
8. **`checkCodeUrlPublic`**, the only network call, deliberately placed after all
   the local checks so a malformed submission never reaches out. GitHub URLs are
   probed as `api.github.com/repos/owner/repo`, the canonical form with `.git`
   stripped, because that is what Ari and Unified fetch and a deep `tree/` URL
   answers 200 for a private repository when signed in. Any other host gets a
   HEAD to the URL as given.

   **Only a definitive negative refuses.** 404, 401 and 403 mean not publicly
   accessible and stop the push. 2xx, 3xx after redirects, 429, 5xx, timeouts,
   DNS failures and TLS errors all pass. A timeout is not evidence of a private
   repository, and on this path a refusal costs a maker a round trip through
   Unified's spot-check process. Being wrong in the passing direction produces a
   record a human can flag; being wrong in the refusing direction blocks a good
   submission for no reason. No authentication is sent, because GitHub answers
   404 to a logged-out request for a private repository anyway.
9. **Claim.** A compare-and-set on `unifiedClaimedAt` being null, taken before
   anything touches Airtable, because the webhook and an operator can race and
   two POSTs leave one submission with two Unified records. The claim needs its
   own column: claiming by clearing `unifiedError` would leave the
   `unifiedAirtableRecordId: null` predicate true for both callers. A pusher that
   loses the claim adopts the winner's record if there is one rather than
   reporting a failure.
10. **Re-read the record pointer after winning the claim.** The first read is a
    snapshot taken before the compare-and-set, so a pusher whose claim landed
    behind a completed push would otherwise walk on with a stale `null`, POST a
    second record and overwrite the pointer, orphaning the first with no trace
    anywhere.
11. **PATCH if there is a record, POST if there is not.**
12. **Persist the new record id immediately.** Airtable has no idempotent create
    we can use: `performUpsert` is PATCH-only and needs a field whose value is
    unique per submission, this table has none (Email is not unique), and
    inventing a merge key would let an upsert overwrite an unrelated record. So
    rather than pretend the POST is atomic, the id Airtable just handed us is
    written straight back to the submission, before any other work. A crash from
    there leaves a recoverable pointer that the next push PATCHes. If the pointer
    write itself fails, nothing can be recovered from our side, so the refusal
    names the orphan and tells the operator not to simply re-push.
13. **Finalise with a compare-and-set on the record id**, not on the row, so a
    late unwind cannot clear the error, stamp `unifiedSentAt` or release the claim
    of a push that is now pointing somewhere else.

Any failure releases the claim so the operator can retry. Leaving it set would
wedge the submission permanently.

Transport retries: up to 5 attempts on 429/500/502/503/504, honouring
`Retry-After`, otherwise 250ms doubling. Airtable rate-limits per token at five
requests a second and a sync paginates plus writes across every table, so it
trips that limit without trying, and without the retry a single 429 loses the
push outright. Writes carry `typecast` so Airtable creates an unseen
single-select option rather than rejecting: `Country` and `State / Province` are
free text from HCA, and one unfamiliar value would otherwise fail every field in
the payload at once and lose the whole submission.

### Fields the app writes, fields a human fills

The app writes, on create and on every PATCH:

`First Name`, `Last Name`, `Email`, `Birthday` (as `YYYY-MM-DD`),
`Address (Line 1)`, `Address (Line 2)` (only when we have one, so we never clear
a cell a human filled in downstream), `City`, `State / Province`,
`ZIP / Postal Code`, `Country`, `Code URL`, `Playable URL`, `Description`,
`Screenshot` (url plus filename), `Justification - Hackatime Project Name(s) +
Date Range(s)`, `Justification - Submitter Hackatime ID`,
`Justification - Specific Technical Features`, and `GitHub Username` plus
`How did you hear about this?` when we have them.

That list is asserted exactly, key for key, in `lib/unified.test.ts`. A test
that only checks the columns we expect to be absent still passes when a new one
appears, and a new one appearing is how a re-push overwrites a human.

`Justification - Hackatime Project Name(s) + Date Range(s)` prefers
`Submission.ariHackatimeProjects` and falls back to the value we build from
Hackatime's own per-project heartbeats. Ari's string is the reviewer's, verbatim,
and it wins when present.

### What our own value is, and where the dates come from

The base's column description specifies the shape, and we now write exactly it:

```
hackatime-project 7/20/2026-7/22/2026, hackatime-project-2 7/21/2026-7/23/2026
```

One entry per project, each with its own start and end, comma separated, `M/D/YYYY`
with no leading zeros. That format is not ours: Hackatime's own project page
renders its start date with `%-m/%-d/%Y`, which produces the same `7/20/2026`.

**The dates are UTC.** Both ends come back from Hackatime as UTC timestamps and
we format them with the UTC getters, so nothing here is shifted by the server's
timezone. This is stated because a date in a cell with no timezone next to it
reads as local, and someone spot-checking `7/20/2026` against their own working
hours will conclude we are a day out when we are not.

### The call

```
GET https://hackatime.hackclub.com/api/v1/users/{uid}/projects/details
    ?projects={urlencoded comma-joined names}&start={ISO 8601}&end={ISO 8601}
Authorization: Bearer {the maker's stored token}
```

`start` is the submission's `hackatimeSourceStartDate`, widened to midnight UTC
when it is a bare date. `end` is the moment of the push. Both are mandatory in
practice: `ProjectStatsQuery` defaults its window to the last year when they are
omitted, so a project that started in 2024 reports a first heartbeat a year ago
and we would write a wrong date into the one field whose entire job is to
evidence the hours. Omitting them fails silently, which is why there is a test
that asserts on the outgoing request rather than on the result.

One call covers every claimed project. It runs in parallel with the existing
age-override read inside `pushFinalSubmission`, so it adds no wall clock. It is
not cached: the end date is the maker's most recent heartbeat and a cached
answer would be a stale one, which is the failure this change exists to remove.

The maker's own token is what authorises it, so it works even when the maker has
public Hackatime stats switched off. Archived projects are excluded by the API
by default, which matches the filter `fetchProjects` already applies.

### It refuses rather than degrades

Anything short of a real range for **every** claimed project stops the push:

| Case | Result |
| --- | --- |
| A named project is absent from the response | Refusal naming the project. The same refusal as a null date, for the same reason: there is no range to write and writing something else is a fabrication. |
| `first_heartbeat` or `last_heartbeat` is null | Refusal naming the project and which of the two is missing. |
| A heartbeat is not an ISO 8601 timestamp | Refusal quoting what Hackatime sent. |
| The body has no `projects` array, is not JSON, or is not an object | Refusal naming the endpoint and what arrived instead. |
| Non-200 | Refusal carrying the status. 404 usually means the stored uid is not the maker's Hackatime id, 401 that the token stopped working. |
| The token cannot be decrypted or the account is unlinked | Refusal telling the operator to re-link Hackatime. |

Nothing is guessed. A null end date is never filled with the submission's
tracking start date, and a name list is never written on its own.

**Why refusing is the right behaviour here.** `CONTEXT.md` R1 makes a submitted
invalid record our liability rather than HQ's. This column is the evidence a
spot-checker reads to confirm the hours, so a plausible wrong date in it is
worse than no record at all: a refusal is recoverable by re-running the push,
and a wrong range is a rejection that names us. The three causes are also
differently actionable, which is why each refusal says something different: an
absent project may be archived, misspelled, renamed or too new for Hackatime to
have reported it yet (a project can take about an hour to appear, per Kavyansh
Khaitan in `#twisted` ts `1789902306.322329`), where a null heartbeat on a
project that is present means Hackatime has no usable timestamps for it.

**A project missing from the response is the same failure as one with null
dates.** It is worth spelling out because they look different in the body. The
aggregation behind the endpoint is `MIN(time)` and `MAX(time)` over heartbeats
inside the queried window, so a project with no heartbeat in that window produces
no row at all rather than a row with two nulls. Absent and null are two encodings
of one state, and the only honest handling of that state is the same refusal. The
one thing that differs is the operator's next step, which is why the two messages
read differently while the outcome does not.

### What this made stricter

The push previously refused only when the source triple was missing entirely.
Now it also refuses when the maker's Hackatime account cannot be read, because a
record whose date range came from nowhere is the thing `CONTEXT.md` R1 is about.
The recovery is the same as any other push failure: fix the cause and re-run.

Never sent: phone, Slack, or anything else unmapped.

A human or the automation owns:

- `Automation - Submit to Unified YSWS`. The bridge. Embassy never sets it.
- `Automation - Unified Justification`. Leave it empty. The automation combines
  the individual `Justification - …` columns, which is exactly the shape the app
  already writes.
- `Optional - Override Hours Spent` and `Optional - Override Hours Spent
  Justification`. The reviewer's approved numbers, entered in the ops base after
  Embassy hands over the raw submission. The app does not check them and must not
  invent columns for them; refusing to forward a decision Ari never made is how
  we avoid emitting a record with the pair blank.
- `Optional - Override Age Justification`. Named in the age refusal.
- `Optional - Override Duplicate Justification`. Named in the duplicate refusal.

---

## Encryption at rest

AES-GCM under `PII_ENCRYPTION_KEY`, which must be a 16, 24 or 32-byte key in
base64. The key import is cached per process; a rejected import is not cached, so
a misconfigured key raises on every call rather than sticking.

The envelope is `v1:<iv base64>:<ciphertext base64>` with a 12-byte random IV.
The version tag exists because the original format was a bare `<iv>:<ciphertext>`
pair, which makes ciphertext and legacy plaintext indistinguishable by shape
alone. `decryptPII` had to guess, and returned its input verbatim whenever it did
not look like an envelope, which silently downgraded to cleartext on key
rotation, on corruption, or on any value written before encryption existed, and
nothing counted or reported the affected rows. Versioning makes the three cases
distinguishable and each one observable.

`decryptPII` handles three shapes:

- `v1:<iv>:<ct>` decrypts. This is the current format.
- `<iv>:<ct>` decrypts, and warns once per value per process
  (`pii_legacy_envelope_read`) so the backlog is discoverable and a migration can
  rewrite it.
- Anything else is returned as stored and logged at error level every time
  (`pii_legacy_plaintext_read`). A pre-encryption row must not take a recipient's
  address page down, but silently rendering stored cleartext is the exact failure
  the versioning exists to expose. Mixed data is the expected state during
  rollout, so this is a deliberate fallback, not an oversight.

**Encrypted:**

- `User.hackatimeTokenEncrypted`.
- The `PassportRecipient` block: `addressLine1`, `addressLine2`, `city`,
  `stateProvince`, `postalCode`, `country`, `dateOfBirth`, `emergencyContact`,
  and the recipient tokens.
- On `User`, the eight HCA identity columns: `firstName`, `lastName`,
  `addressLine1`, `addressLine2`, `addressCity`, `addressState`,
  `addressPostal`, `addressCountry`. `auth.ts` writes them through
  `encryptIfPlaintext`, and `scripts/backfill-user-pii.ts` migrates rows that
  predate it.

**Not encrypted:** `User.birthdate`, `User.name`, `User.email`,
`User.displayName`, `User.image`, and the various ids. `birthdate` is `DateTime?`
and every reader wants a `Date`, so encrypting it means a column type change plus
every arithmetic site that touches it, including `calculateAge`, which is the one
number the over-18 gate depends on. That is separate work; leaving it is the
smaller known risk (OPEN_QUESTIONS Q13).

**The read path** decrypts at three places: the fulfilment queue (the address
block), the recipient token page (the `PassportRecipient` fields), and the Unified
push (the eight `User` fields). Hackatime tokens decrypt at their own
call sites.

A field that fails to decrypt is **nulled** and logged
(`pii_field_decrypt_failed`), never returned as the envelope. Returning it would
render `v1:iv:ct` straight to a recipient as their address, or ship it into
Unified, and it looks like a real value until a human reads it. A null shows as
unavailable, which is honest.

The push decrypts **before** the required-field check, not after. That check
treats an envelope as non-blank, so checking first would let a maker whose PII
fails to decrypt walk through the "is the address present?" gate and put an
envelope in Unified's Address field. Worse than a refusal, because it looks
right.

`encryptIfPlaintext` is what makes `auth.ts` safe. Auth.js `updateUser` receives
a partial user, and a partial update that echoes a field back would re-encrypt
an already-encrypted value into a nested `v1:v1:…` blob that decrypts to garbage
on the next read. The envelope test is deliberately conservative: anything not
recognisably an envelope is treated as plaintext and encrypted, because a
plaintext value that happens to look like an envelope is not a shape HCA produces
for a name or a city.

Reading any of it at all is SUPERADMIN-only. `hasPIIAccess` is narrower than
`hasRole(role, "ADMIN")` on purpose: ADMIN runs the programme and legitimately
needs email, role, Slack/HCA/Hackatime ids, credits and timestamps, none of which
identify a maker as a person. Anything that does is SUPERADMIN-only, so a
compromised admin account cannot read the identity of the makers it administers.
`redactForRole` substitutes the literal string `"withheld"` rather than null, so
an unauthorised view shows that a value exists without showing it.

---

## The operational Airtable mirror

A separate base, mirroring Postgres for operators. Nothing here touches the ops
table above.

`AIRTABLE_MIRROR_PII` decides the shape, read at call time rather than at startup
so an operator surface can report the live value. `true` or `1` is on, anything
else including a typo is off. With it off, the columns in `PII_COLUMNS` are
dropped from the field list **and** named in `cfg.withheld`.

The withheld mechanism exists because omitting a column only stops future
writes. An Airtable PATCH leaves omitted fields untouched, so a value already in
the base would outlive the flag being turned off forever while the sync reported
the table clean. So the sync also **reads** the withheld columns and PATCHes an
explicit `null` over anything it finds. An empty string counts as already empty,
since nulling it would be a write that changes nothing. Only columns the mirror
actually declares appear in `withheld`, so there are no phantom names to fail a
clearing PATCH on.

What flipping the flag does and does not accomplish:

- It stops adding PII. Always.
- It blanks the cells it can see, on the rows this run reads.
- It cannot recall anything. A value already read out of Airtable, exported,
  screenshotted or synced into another tool is outside our control, and Airtable
  keeps its own cell revision history. This reduces a base; it does not
  un-disclose.
- `clearedPiiCells` counts cells this sync saw blanked. It is not a count of
  exposure removed.
- `piiClearUnavailable` is set when the base rejects the read of a withheld
  column, so the sync cannot tell whether they hold anything. "The columns are
  not readable" and "the columns are clean" are different answers and only one
  is safe to act on, so the first is reported rather than the second assumed,
  and the table still syncs.

Four tables are capped at 2000 rows and never pruned: `Credit Transactions`,
`Order Events`, `Email Deliveries` and `Journal Entries`. Rows outside the read
window keep their PII, and `lib/services/retention.ts` cannot help because it
only ever touches Postgres. Retention deleting an `EmailDelivery` leaves its
recipient email and the raw provider error sitting in the base indefinitely.
Their withheld columns are still cleared, on the rows inside the window.

`Users` carries no legal name. `name`, `firstName` and `lastName` left the field
list along with `PII_COLUMNS`, and `displayName` takes `name`'s place so the
default mirror still withholds every human-readable identifier. Opting in
restores `email` and `displayName` and never a legal name.

`Submissions.hackatimeProjects` is withheld alongside `hackatimeUid`. The project
list is the maker's own readable names, classified as sensitive, and shipping it
while gating the opaque handle beside it was backwards: dropping the handle and
keeping the readable one gives the same linkage away more legibly.
`hackatimeHours` stays, because a count is not PII and it is what a reviewer needs
to work out the hours.

Pruning deletes base rows whose id is not in the DB read, but never when that
read came back empty, so a broken query cannot wipe a table, and never for the
capped tables, where a partial read would delete real history. `pruneStale` is
spread rather than rebuilt in `enabledMirrorTables`, and that matters: the prune
test is `pruneStale !== false`, so a rebuilt config that dropped the key would
read as "prune" and delete everything past the 2000-row window on the
append-only tables.

A base row with a blank or non-string id matches nothing and counts as nothing
stale, so every DB row looks unseen and each run appends a full duplicate set.
The sync stops instead of growing and says which table to fix.

Airtable 422s on an unknown `fields[]` entry, so a read that names a withheld
column the base does not have falls back to reading only the mirrored columns.
That is the case where there is nothing to clear, and it is tolerated for exactly
that reason. Any other 422 is a real read failure and propagates.

Retries: 429/500/502/503/504 up to 5 times, honouring `Retry-After` capped at
30s, otherwise 500ms doubling capped at 8s. Reads page at 100 rows; writes go 10
records at a time. Error bodies that are not JSON are ignored rather than fatal.

---

## Shop credits and refunds

`lib/services/shop.service.ts`.

A per-user advisory lock keyed `embassy:buy:<userId>` is taken before any
read-then-write check, so two concurrent buys cannot both pass the balance or
stock test.

Stock is decremented conditionally (`where stock >= quantity`), so it cannot go
negative even when the read and the write race. `maxPerUser` counts orders that
are not cancelled.

**A refund claims the cancellation with a conditional update on status
PENDING.** The predicate is PENDING and not `not: "CANCELLED"`, and the difference
is money: a FULFILLED order means the prize has already been handed over or the
grant link sent, so refunding it would pay the buyer back *and* return the stock
to sellable. Returning an already-shipped prize is a different operation with its
own transition. The passport branch of the same code already refused DELIVERED
for the same reason.

Already cancelled and already fulfilled are reported as different errors,
because they need different operator action.

A refunded passport is also cancelled on its passport order unless it is already
DELIVERED, CANCELLED or ERROR, so the buyer does not keep both the passport and
the credits and the active order stops blocking another purchase.

---

## Where getting it wrong costs a maker money or gets the org fined

- Paying `hackatimeHours` instead of the approved hours overpays the maker, then
  pushes the inflated number to Unified, where claiming more than was approved is
  its own problem.
- Hiding a deflation, or inventing a justification for one. Blanket cuts with no
  reason given have cost makers thousands of credits.
- Letting an admin-set ACCEPTED reach Unified: blank Override Hours Spent,
  verdict #8.
- Writing a second Airtable record for one project. That is the duplicate,
  verdict #1, and the harshest verdict in the table.
- Shipping an undecryptable envelope as somebody's address, which reads as real
  until a human opens it.
- Forwarding a private repository: verdict #11, and Ari records no commits for it
  so the record arrives with no evidence behind it.
- Forwarding a screenshot whose extension lies, or a non-still image: verdict #9.
- Refusing a good submission because of our own network trouble, on the one path
  where refusal costs a maker a round trip through spot-check.
- Paying an award twice, or reversing one that was never made.
- Sending `User.name` to Ari, to the mirror, or anywhere else a third party can
  read it.
- Shipping a record whose `Justification - Specific Technical Features` is empty
  or holds the maker's pitch. The base's automation concatenates that column
  unguarded, so a blank arrives at Unified as a heading with nothing under it,
  and every fine that names a vague justification names this column.

## The age override was unfixable, and nobody noticed for a week

`CONTEXT.md` R3 says the over-18 gate exists so the justification is written
*before* review. The gate refused at 18 and told the human what to do:

> Fill "Optional - Override Age Justification" on this submission's row in the
> YSWS Project Submission table, then re-run the push.

That instruction could never be followed. `buildUnifiedFields` is a pure function
and had no way to see Airtable, so it refused at `age >= 18` on every call. The
column was never read back anywhere in the codebase: `grep -rn 'Optional - Override
Age Justification' lib app scripts` returned the error string and a test asserting
the error string, and nothing else.

So a maker aged 18 or over could never be shipped to Unified at all. Every re-run
produced the identical refusal. There was also no row to fill, because the row is
only created after validation passes, so even a human with Airtable open had
nothing to write in.

This is consistent with the program having zero entries in Unified.

### How it works now

`UnifiedFinalInput` takes `ageOverrideJustification`. `pushFinalSubmission` reads
it from the existing Airtable row before validating, and the gate refuses only
when the applicant is 18 or over **and** that column is blank.

When there is no row yet and the applicant needs an override, the push creates the
row first, using the field set built with the gate relaxed, and then fails with the
row id. The row sits at `1–Pending Submission` and nothing has gone to Unified. The
human fills the column, re-runs, and the second attempt reads the column, passes,
and PATCHes the same row.

The relaxed value is a sentinel that only satisfies the gate. It cannot reach
Airtable, because `Optional - Override Age Justification` is not a field the app
writes, so a re-push will never overwrite the human's words with a machine's. There
is a test asserting exactly that.

### How the two gates order

The technical-features refusal runs **before** the age gate, and the seeded row
carries `Justification - Specific Technical Features` when Ari sent one. The
alternative ordering looks better and is not: it tells an 18 or over maker to
fill a column on a row that does not exist yet, which is the bug this section
is about. In this order a maker missing both hears about the assessment first,
which is the thing only Ari can produce, and the age path works normally once it
arrives.

### The open policy question

R3's wording implies the app should *write* the justification, since the point is
that it "exists before review". If that is right, the column should be populated
with a factual line derived from the applicant's age, rather than being a column a
human has to find. That is a product decision, not a bug fix, so it has not been
made. What is fixed is that the documented recovery now actually works.

---

## What the delivery receipt actually promises

`AriWebhookDelivery.deliveryId` is the primary key and the first statement in the
webhook transaction. Until this pass it was also, in practice, the only thing that
decided whether a delivery had succeeded: any path that returned without doing the
work still committed, so the receipt was burned, the submission was untouched, and
`on_event` returned undefined, which the SDK turns into a 204. Ari read that as a
delivery it did not need to retry.

Four paths did that. No submission row for `event.external_id`, a row that
disappeared between the two reads, an approval for a row that was no longer
`SUBMITTED`, and the `ship.updated` / `review.fraud` branch. Three of the four
logged nothing at all. The maker saw "In review" and the reviewer saw approved,
and the only record of the event was a row that said it had been dealt with.

The receipt is doing two incompatible jobs. It is the dedupe key, which has to be
written first so a concurrent redelivery cannot double-apply, and it is an
acknowledgement of success, which cannot be known until the work is done. The fix
splits them rather than picking one.

`handleEvent` now returns an audit payload, and everything else leaves the
transaction by throwing. Throwing is what makes the transaction roll back, which
is what makes the receipt not survive. `DeliveryNotApplied` carries the reason,
the structured log context, an optional audit payload, and one flag:

| Case | Thrown from | Response | Receipt |
| --- | --- | --- | --- |
| Replay of a known delivery id | the dedupe guard | 204, silent | already there |
| Unknown event name | before the transaction | 204, warn | not written |
| No submission row | after the dedupe guard | 204, error logged | not written |
| Row vanished between reads | after the dedupe guard | 204, error logged | not written |
| Approval for a row that is not `SUBMITTED` | after the dedupe guard | 503, error logged, `SUBMISSION_APPROVAL_NOT_PENDING` | not written |
| Decision for a row no longer pending | after the dedupe guard | 204, warn | not written |
| Accounting refuses the award | the quarantine branch | 204, error logged, `SUBMISSION_APPROVAL_QUARANTINED` | written |
| Everything else | the normal return | 204, audit row written | written |

**A receipt is written only when the handler did the work or reached a deliberate
terminal state.** The approval that cannot be applied is the one case that gets a
503, because that is the case a later retry can fix: the row may be reopened by a
reset, or a corrected approval may arrive, and the audit row records the
delivery id and the status that blocked it. Retrying a permanent refusal forever
is the thing to avoid, which is why the accounting refusal and the fraud branch
ack 204 instead.

The distinction is between "nothing to do" and "could not do". A submission that
does not exist will never exist, so retrying is pointless and an error log is the
whole answer. An approval for a REJECTED row is a timing problem: the same
delivery id, sent after the reset, lands. Note that the receipt is not burned in
either case, so a genuine replay is still deduped by the first branch and still
applies nothing twice.

The audit row for the refused approval is written after the rollback, so it
survives the transaction that refused the award. It names the delivery id, the
ari event id, the status, and the credits, which is everything an admin needs to
find the delivery and read Ari's side.

### The quarantine on the approval path

`assertSubmissionCanBeAwarded` was awaited bare on the approval path, so a
`SubmissionAccountingError` unwound the transaction, the receipt with it, and the
handler with it. That is a 500 with no audit row, because the audit write happens
after a commit that never happens. The most likely trigger is the fails-closed
legacy check: any other row for the same user, or the same Hackatime uid, that is
SUBMITTED, ACCEPTED or awarded and is missing its source triple blocks the award.
Maker-specific, permanent, and silent.

It now follows the pattern `review.reverted` and `review.requeued` already use.
The error is caught, the reason becomes `reviewReason`, the submission is held at
REJECTED rather than being marked approved with no credits, and the audit action
is `SUBMISSION_APPROVAL_QUARANTINED`. The rejection is the point: a maker whose
approval was refused by our own bookkeeping has to be able to see that and ask us,
rather than sitting on "In review" forever. The quarantined approval acks 204,
because retrying cannot clear a legacy source triple. Only an admin can, through
`bun run settle:approved <id>`.

### Logging

Every diagnostic in this route goes through `createLogger({ component:
"ari-webhook" })`, not `console`. Production runs pino at `info` with no
pretty-print transport, so a `console.warn` is close to invisible, and these are
the only trace of a refused approval, an unknown event name, or a failed fraud
check. Each line carries the delivery id and the submission id, which is the pair
that joins a log line to a row in `/admin/activity`. No maker email and no
reviewer note text is logged, and `tests/fixtures/ari-webhook-delivery.ts` asserts
that by serialising every captured line.

### The phase a requeue writes

`review.reverted` and `review.requeued` used to pick their phase from the event
name, so a requeue wrote `requeued`. That value is in no `AriShipPhase` union, the
SDK's phase set rejects it, and `lib/ari-phases.ts` does not list it in
`ARI_PENDING_PHASES`. `isAriShipUpdatable` therefore said no, so
`sendSubmissionToAri` refused the maker's resend with "Ari has already finished
reviewing this project" immediately after Ari had requeued it.

The route writes `review` for a requeue. That is a phase Ari reports, it is in
`ARI_PENDING_PHASES`, and it is what a ship back in the review queue actually is.
`reverted` stays `reverted`, since that is Ari's own word for the other event and
is already handled as a re-sendable terminal phase. The event name stays in the
audit row (`SUBMISSION_REQUEUED`) and in `detail`, so the distinction between the
two resets is not lost.

The phase a requeue writes is the route's decision. `lib/ari-phases.ts` owns the
pending-phase set and was not wrong; `requeued` was never in it, and adding it
there would have made the resend path accept a phase Ari cannot report.

### The dead branch in the pull path

`scripts/sync-ari.ts` had `if (data.status === "REJECTED")` after the phase
update. `data` is only ever given `ariPhase`, `ariLastSyncAt` and `ariDecision`,
so the condition was never true and the rejection log line below it was
unreachable. The same message is logged for real at line 174, on the path that
actually marks the row rejected, so the second copy was dead and the first was
live. Deleted rather than repaired: there is nothing for the condition to fire on,
and adding a `status` write would be a change to what the pull path pushes. The
test asserts the message appears once in the source and that nothing reads a
`status` key off `data`.
