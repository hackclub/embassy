# What the Unified automation is actually waiting on

Research run 2026-10-05. Airtable read-only, Slack read-only, no writes anywhere.

## The answer

**It is waiting for a human to tick the checkbox `Automation - Submit to Unified YSWS`.**

It is not waiting on the hours fields. `Optional - Override Hours Spent` is not a
gate. Two independent lines of evidence, one structural and one from staff.

### Evidence 1: the status column is a formula, and we can read the formula

`Automation - Status` is not a single-select that anyone edits. It is a formula
field (`fldNp0iF4LnilOMYL`), and the base metadata endpoint returns its source:

```
IF(
  {Automation - Submit to Unified YSWS}, "1.5–Processing",
  IF(
    {Automation - Error}, "0–Error – See Notes",
    IF(
      {Automation - First Submitted At}, "2–Submitted",
      "1–Pending Submission"
    )
  )
)
```

Our record `recWyuviR9b5hBCAD` sits at `1–Pending Submission`, which is the
fallthrough. All three inputs are empty:

```
Automation - Submit to Unified YSWS    (checkbox)     empty, unticked
Automation - Error                     (multilineText) empty
Automation - First Submitted At        (dateTime)      empty
```

So the record is not stuck because something failed. It is at its initial state
because nobody has released it. The formula has four states and the record is in
the fourth, the one you get before anyone acts.

`1.5–Processing` is the state a record enters the moment the checkbox goes on.
That is the whole trigger: a checkbox tick.

### Evidence 2: staff say the same thing

santi, `#hq`, 2026-08-25, ts `1787613069.526369`:

> an human is the one that must press the funny checkbox saying "Submit to unified"

felix, `#meta`, 2026-07-18, ts `1784390077.380969`, replying to Emme:

> I'm very unpaid and still fill Optional - Override Hours Spent Justification and
> click Automation - Submit to Unified YSWS

felix runs mc-modding on Airtable. He describes the whole release step as two
things: fill the justification, tick the box. The hours *number* is not in his
list.

### Evidence 3: the checkbox self-clears

jim, `#hq-engineering`, ts `1760738300.931529`:

> I tried ticking the checkbox to submit to unified db but instead of it
> un-ticking automatically after some seconds, it stayed ticked iirc

That is the automation running: it claims the checkbox, does the work, unticks
it, writes `Automation - First Submitted At`, and the formula flips to
`2–Submitted`. jps described the completed half of that same run in the parent
thread (`#hq-engineering` ts `1760718349.718879`):

> When I check 'Submit to Unified YSWS' the automation status shows 'Submitted'
> and it gives a date/time

## The premise that turned out to be wrong

The brief I was given said `Automation - Unified Justification` being populated
proves "the automation has run at least partially". It does not.

`Automation - Unified Justification` is **also a formula field**
(`fldfVuigiI3NP746y`). Its full source:

```
IF(
  {Optional - Override Hours Spent Justification},
  {Optional - Override Hours Spent Justification},
  CONCATENATE(
    "[HACKATIME]\nHackatime ID: ", {Justification - Submitter Hackatime ID},
    "\nHackatime Projects: ", {Justification - Hackatime Project Name(s) + Date Range(s)},
    IF({Justification - Lapse Links, comma-separated}, "\nLapse Links: " & ...),
    "\n\n[SPECIFIC TECHNICAL FEATURES]\n", {Justification - Specific Technical Features},
    IF({Justification - Deflation Justification}, ...),
    IF({Justification - Alternate Tracking Method}, ...),
    IF({Justification - Additional Justification}, ...)
  )
)
```

Airtable evaluates that the instant the record exists, with no automation
involved. Our record shows a populated value because `lib/unified.ts` wrote the
individual `Justification - ...` fields and Airtable did the rest. That is R17
working exactly as the guidelines describe, and it is not evidence of anything
downstream running.

So: nothing has run on this record. Not partially, not at all. The four
automation-owned fields are all empty, including `Automation - YSWS Record ID`
and `Automation - Last Updated At`, which the automation would have written on
its first pass.

## Does it run on a schedule?

No evidence of any scheduled trigger, and the mechanics argue against one. The
status formula only leaves `1–Pending Submission` via the checkbox, so a timer
would have to set the checkbox itself, and then the status would have moved.

Two known failure modes point the same way, both from `#hq-engineering` ts
`1760718349.718879` (2025-10-17, 11 replies). A revoked PAT in the automation
script made the run report success falsely while producing no Unified record.
zrl shipped a fix. Nothing about that needed a cron.

Treat it as record-driven only. The automation is not going to wake up and
notice our record.

## Does populating a field release the record?

No. Writing to any field on the row does not release it. The checkbox is the
release. This is the direct answer to the question that was blocking the hours
policy:

**Filling `Override Hours Spent` would not have moved this record, and it would
not have moved a minor's address and date of birth into Unified.** The two
decisions in `docs/HOURS-POLICY.md` are not linked. The person who was told to
hold off on the hours field until this was settled was right to wait and wrong
about what they were waiting for.

The thing that does move a minor's PII into Unified is a person opening our base
and ticking a box. That is a different risk with a different owner.

## Is `Optional - Override Hours Spent` required?

Almost certainly not, and the field name says so out loud. It is prefixed
`Optional -`, alongside three siblings that are unambiguously optional:
`Optional - Override Hours Spent Justification`, `Optional - Override Age
Justification`, `Optional - Override Duplicate Justification`.

What other programs do, from Slack:

- **felix (mc-modding)** fills the *justification* and ticks the box. He does not
  mention filling the number. `#meta` ts `1784390077.380969`.
- **msw (HQ, Stardance)** runs the opposite order and it is a human review, not a
  field check. `#stardance-construction` ts `1789878746.492509`:
  > all you gotta do is check the screenshot, then check the box. if the screenshot
  > is invalid put in the `Automation - Error` field "screenshot is a logo" or
  > something like that
- **Rishaan (beest)** uses the override only when hours need changing away from
  Hackatime. `#beest-help` ts `1785607413.192209`:
  > I can override, but then those extra hours can't be submitted to any other ysws
- **msw on backfill** asked felix to fill the *justification* on old approved
  records, not the number. `#mc-modding` ts `1776703093.626549`.

Nobody in any of these threads describes the hours number as required. The
pattern is: fill the justification when the hours need explaining, tick the box
to release.

`docs/HOURS-POLICY.md` cites spot-check verdict #8 for this. I could not re-read
the Spot-Checks table tonight (see the limitations section), so treat this as
strong-but-unconfirmed. What tips it is that HQ named the column `Optional -` and
the field ships that way in their own base template.

## The two config records, field by field

### `YSWS Config` (`tblyErz3m8IAunsMH`)

Two columns: `Key` (singleLineText), `Value` (singleLineText). One row.

```
recAfuTk1pLyAUlkm   created 2026-09-09T18:59:27Z
  Key    "YSWS Program (Airtable ID)"
  Value  "recQq7MqVx468nleJ"
```

That value points at a record we cannot see. Fetching `recQq7MqVx468nleJ` from
all three tables in this base returns
`INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND`, so it is not in this base. It is
almost certainly the program's row in the Unified YSWS base, which is where the
money is calculated from. Nothing here looks wrong, and nothing here looks like a
gate on forwarding. One row, one key, set before our first record existed
(2026-09-09 vs 2026-09-30).

Worth noting that this table is a key/value pair table with a single row. If the
automation needed a config key beyond the program ID and it were missing, the
obvious symptom would be an error rather than a permanent `1–Pending`. Our
record has no error. So nothing is missing.

### `Sponsor Config` (`tbl4OnDrURDZskdQG`)

Two columns: `Program ID` (singleLineText), `Budget` (multilineText). One row.

```
rec4X3HAQzB8e1GkD   created 2026-09-09T19:10:28Z
  Program ID  "Embassy"
  Budget      "4.50/hr"
```

Both fields set, both plausibly correct. These are the only two columns the
table has, so there is nothing unset to find. Our program is registered and
priced.

## Two things I found that are worse than the hours field

Both on the same record, both would fail a spot check, neither is about the
automation.

**`Screenshot` is empty.** msw describes the reviewer's job as checking the
screenshot and then ticking the box. There is nothing to check. `lib/unified.ts`
treats Screenshot as required (`buildUnifiedFields`, `lib/unified.ts:327`) and
`checkScreenshotUpload` refuses anything that is not an Embassy-hosted still
image. So this record was written before that check existed, or the field was
cleared after. Either way, on the record as it stands, the screenshot review
that precedes the checkbox cannot be done.

**`Justification - Specific Technical Features` is empty.** It is a required
input to the combined justification formula, and it is the one field that is not
guarded by an `IF`, so it renders as an empty heading:

```
[HACKATIME]
Hackatime ID: 23629
Hackatime Projects: ara, arcane.fallout, button (tracking since 2026-09-01)
Lapse Links: https://lookout.hackclub.com/api/media/...

[SPECIFIC TECHNICAL FEATURES]

```

with nothing after it. That reads as an unfinished submission to a spot-checker.

Also on the record, for the record: `Description` is `34yhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh`,
and `GitHub Username` is empty while `Code URL` and `Playable URL` are both the
same repository. None of this is a code bug, it is what the owner's own test
submission looks like. But if this record is ever released it is not a record we
want in the Unified database, whatever the hours policy says.

## The automation list is not readable through the API

`GET /v0/meta/bases/{id}` returns only the base envelope:

```json
{"id":"appHfbs5dCK9ezDyK","name":"YSWS - Embassy","permissionLevel":"create",
 "createdTime":"2026-09-09T18:57:40.000Z","workspaceId":"wspTl1b0skO6fQ9n1"}
```

No automations array. The Airtable REST metadata API does not expose automation
definitions, so I could not read the trigger condition directly from the
automation itself. Everything above about the trigger is inferred from the status
formula (which is authoritative, since it *is* the thing that changes) plus four
independent staff statements. The base is named "YSWS - Embassy", created
2026-09-09, which is consistent with HQ having set it up for this program.

What would still be worth confirming with HQ: whether the automation has any
additional guard of its own beyond the checkbox (a required-field precheck, a
budget lookup that could fail). The status formula cannot show that.

## Limitations

**I could not read the guidelines.** `hackclub.gitbook.io/ysws-project-submission-guidelines`
returns "Authentication missing to access this content" in a headless browser.
The deep path
`.../BLBRN8LIfoCZhFV6oMNR/override-hours-spent-justification` returns HTTP 401 to
a plain fetch. `.../ysws-project-submission-guidelines.md` redirects to an
email login wall. `agent-browser webmcp list` reports no tools registered on the
page, so the `getPage` tool that unlocked these documents in an earlier run is
not available to me now. I have not read the Spot-Checks table or the Required
Fields table tonight. Any claim in this document or in `docs/HOURS-POLICY.md`
that rests on them rests on an earlier read by someone else.

**I did not ask anyone.** No Slack message was sent. The question for `@lfd` is
drafted below, not posted.

## The question for @lfd

Drop this into `#hq-engineering` or `#ask-the-ysws-orgs`. It is worded so it can
be pasted as-is.

> hi lfd, question about the Unified automation in the YSWS Project Submission
> base. I can see the `Automation - Status` column is a formula that goes to
> `1.5–Processing` off the `Automation - Submit to Unified YSWS` checkbox, so I
> think nothing happens until a human ticks that box. three things I'd like to
> confirm rather than guess at:
>
> 1. is the checkbox the only trigger, or does the automation also have its own
>    precheck on required fields? i.e. could I tick it on a record with a blank
>    screenshot and get an error instead of a submission?
> 2. is `Optional - Override Hours Spent` ever required, or is it only for when
>    the hours differ from Hackatime? the column is named "Optional -" in your
>    base so i'm assuming the latter, but the Spot-Checks table lists a verdict
>    for blank required fields and i can't read the table (it's behind auth) so
>    i'd rather ask than get fined.
> 3. if the automation errors on a run, does it write `Automation - Error` and
>    un-tick the checkbox, or can it sit ticked?
>
> ours is stuck at `1–Pending Submission` since 30 Sep with the checkbox
> unticked. program id is "Embassy", budget 4.50/hr. happy to move the record
> either way, just want to know what the gate actually is first.

## What I would do next, in order

1. Ask the question above. It settles the hours question and the screenshot
   question together.
2. Do not tick the checkbox on `recWyuviR9b5hBCAD` until the screenshot and the
   description are fixed. Not for PII reasons. Because the record is not one we
   want in Unified.
3. Fix the two required-field gaps in `buildUnifiedFields`
   (`lib/unified.ts:317-430`): `Justification - Specific Technical Features` is
   not in the required list and is not written, and neither is `GitHub Username`.
   That is a real code finding and I have not touched it.
4. Only then decide the hours policy, on its own merits, as a policy question.
   It is no longer load-bearing for the stuck record.

## Sources

| Fact | Source |
| --- | --- |
| `Automation - Status` formula, verbatim | Airtable `GET /v0/meta/bases/{base}/tables`, field `fldNp0iF4LnilOMYL` |
| `Automation - Unified Justification` formula | same, field `fldfVuigiI3NP746y` |
| Our record's four automation fields all empty | `GET /v0/{base}/tblIZnsWz1Tj07Nnv` |
| `YSWS Config` single row | `GET /v0/{base}/tblyErz3m8IAunsMH` |
| `Sponsor Config` single row | `GET /v0/{base}/tbl4OnDrURDZskdQG` |
| Base envelope, no automation list | `GET /v0/meta/bases/{base}` |
| 8405 entries, 0 mentions of embassy or kyoumi | `https://ships.hackclub.com/api/v1/ysws_entries`, checked this run |
| "an human is the one that must press the funny checkbox" | `#hq` ts `1787613069.526369`, santi |
| felix fills justification, ticks box | `#meta` ts `1784390077.380969`, felix |
| screenshot check then check the box, `Automation - Error` | `#stardance-construction` ts `1789878746.492509`, msw |
| checkbox self-unticks after processing | `#hq-engineering` ts `1760738300.931529`, jim |
| `2–Submitted` + date/time after ticking | `#hq-engineering` ts `1760718349.718879`, jps |
| revoked PAT made the run falsely succeed | same thread, `#hq-engineering` ts `1760718349.718879`, 11 replies |
| override used only when hours differ | `#beest-help` ts `1785607413.192209`, Rishaan |
| backfill ask was about the justification, not the number | `#mc-modding` ts `1776703093.626549`, msw |
| guidelines unreadable tonight | direct fetch, 3 URLs, 401 / login wall |