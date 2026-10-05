# The hours fields, and who fills them

Open. Needs the owner's decision. Nothing in the code has been changed, and
nothing in Airtable has been changed.

## What was wrong in the first version of this document

I originally wrote that the record was stuck because the hours field was blank,
and that filling it might release a minor's personal details into Unified. Both
claims were wrong. I had inferred the cause from a status value instead of
reading the field definitions.

- The column is `Optional - Override Hours Spent`. The `Optional -` prefix was
  dropped throughout this document and in the code comments, which is how the
  wrong name survived.
- `Automation - Status` is a **formula**, not a dropdown anyone edits. Its source
  is `IF({Automation - Submit to Unified YSWS}, "1.5–Processing", IF({Automation -
  Error}, "0–Error – See Notes", IF({Automation - First Submitted At},
  "2–Submitted", "1–Pending Submission")))`. So `1–Pending Submission` is the
  fallthrough state a record sits in before anyone acts.
- `Automation - Unified Justification` is **also a formula**. Airtable evaluated it
  the instant the record existed, from the individual `Justification - ...` fields
  we wrote. I read its presence as proof the automation had run. It proves
  nothing. `Automation - YSWS Record ID` is empty too, so nothing has run at all.

## What is actually blocking it

A human has to tick the checkbox `Automation - Submit to Unified YSWS`. That is
the trigger, and it is the only thing that is missing.

Two staff confirm it independently:

- santi in `#hq`, ts `1787613069.526369`: "an human is the one that must press the
  funny checkbox saying 'Submit to unified'".
- felix in `#meta`, ts `1784390077.380969`: "I still fill Optional - Override
  Hours Spent Justification and click Automation - Submit to Unified YSWS".

So the record is unreleased, not stuck. Nobody has made the decision.

## The real blocker, which is worse

`Screenshot` is a `multipleAttachments` column and it is **empty** on our record.

That is a required field, and spot-check verdict #8 is a blank required field. So
the record would most likely pick up a fine the moment anyone ticks the checkbox.
The hours field is a much smaller problem than the missing screenshot.

**The code is fine.** I said otherwise twice before checking, and both halves were
wrong. `buildUnifiedFields` does write the field (`lib/unified.ts:407`, since
`da695dc` on 2026-10-01) and `checkScreenshotUpload` does require it (since
`5a9cb21` on 2026-10-04), refusing a blank, non-https, foreign-hosted or
unverifiable one. The record was created 2026-09-30, before either existed. So
this is one stale row to backfill, not a defect to fix.

The gate is demonstrably live: the other ACCEPTED submission in the database failed
with `Required fields missing: Screenshot`, which is that check refusing to push.

`Justification - Specific Technical Features` **is** a genuine code gap. The app
never writes it, `grep` returns 0 in `lib/unified.ts`, and the combined formula
does not guard it, so it renders as a dangling empty heading. The guidelines mark
it "Always required" and spot-check #14 hits it.

## The state of the record

```
recWyuviR9b5hBCAD   created 2026-09-30
  Automation - Status                        1–Pending Submission  (formula fallthrough)
  Automation - Submit to Unified YSWS        unchecked             <-- the actual blocker
  Automation - First Submitted At            empty
  Automation - YSWS Record ID                empty                 <-- nothing has run
  Automation - Error                         empty
  Automation - Unified Justification         populated, but a formula
  Optional - Override Hours Spent            blank
  Screenshot                                 EMPTY                 <-- required, would fine
  Justification - Specific Technical Features  empty
```

## Why the hours field is blank

`lib/unified.ts` deliberately does not write the hours pair. The reasoning when
that was written: the hours a YSWS claim are a reviewer's judgement, and an app
that fills them would be rubber-stamping a number nobody checked.

That reasoning is defensible, and it is also why the field ships empty. So there
are two ways to be wrong here, and the code is caught between them: the app does
not write the field, and no human has written it either.

`Optional - Override Hours Spent Justification` is a separate question and may
already be correct. Per R17 in `CONTEXT.md`, a smaller YSWS using Airtable
directly is told to leave the combined justification field empty and let the
formula build it from the individual `Justification - ...` fields. So its absence
is expected. Do not "fix" it.

## What is no longer a problem

I previously wrote that filling the hours field might be what released the
record, and that it would therefore move a minor's home address and date of birth
into a third-party system. That was wrong about the mechanism.

Filling the hours field does not release anything. The checkbox does. So the
hours decision can be made on its own merits, with no PII consequence attached,
and I have corrected the advice I gave on Slack.

The privacy point still stands on its own, and it is now sharper rather than
weaker. The record carries a full name, home address and date of birth, its
author is 16, and the only thing standing between that and Unified is one unticked
checkbox. That is a deliberate human gate, which is the right design. It should
stay a human decision, made knowingly.

## The order to do this in

The screenshot is the blocker, not the hours field. Ticking the checkbox with the
screenshot still empty is what earns the fine.

1. Add a screenshot to the record.
2. Fill `Justification - Specific Technical Features`, so the combined
   justification stops rendering a dangling empty heading.
3. Decide the hours question, then fill the field if the decision is to fill it.
4. Only then tick `Automation - Submit to Unified YSWS`.

Steps 1 and 2 are Airtable writes in the ops base. I have not made them. The
screenshot in particular has to come from the maker rather than from me.

## The three options for the hours field

### 1. A human fills the field after each push

Status quo, made explicit. The app keeps its hands off the number.

- Cost: one manual step per approved project, forever.
- Risk: low technical risk, real operational risk. A field nobody fills stays
  blank, and one record already proves that happens.

### 2. The app writes the field from Ari's approved figure

`event.review.approved_hours` is the reviewer's number. R16 established that it is
per ship and post deflation, and the credits webhook already awards on it.
Writing the same figure into the override field makes the two agree.

- Cost: none per push.
- Risk: a policy change. It makes the app the source of a number the guidelines
  treat as a human override. If Ari's figure and the Unified figure ever disagree,
  the app has silently picked a side.
- What it needs: sign-off, plus a guard so it can only ever write the reviewer's
  figure and never the raw Hackatime snapshot. Writing our own snapshot into a
  field called "Override" would be the worst version of this.

The `Optional -` prefix cuts against filling it automatically. Whoever wrote that
prefix was telling programs the field is not required.

### 3. The app writes it from the Hackatime snapshot

Do not do this. It is the app claiming hours for a maker with no reviewer having
looked. R1 makes that our liability.

## What I recommend

Option 1, and I have changed my mind about this.

I previously recommended option 2. What changed is the column name. It is
`Optional - Override Hours Spent`. The `Optional -` prefix, sitting on the same
table as `Optional - Override Duplicate Justification` and `Optional - Override
Age Justification`, says the field exists for programs that need to override and
is not part of the required set.

On that reading, leaving it blank is correct behaviour rather than an oversight,
and the fine risk I was worried about may not exist. I cannot confirm that,
because the guidelines are behind authentication and spot-check verdict #8 is
quoted second-hand in `CONTEXT.md` R2.

So: leave it blank, ask `@lfd` whether it is ever required, and spend the effort
on the missing screenshot, which is unambiguous.

## The question for `@lfd`

Paste-ready wording is in `docs/RESEARCH-UNIFIED.md`. Three things:

1. Is `Automation - Submit to Unified YSWS` the only trigger, or does the
   automation also run a required-field precheck first?
2. Is `Optional - Override Hours Spent` ever required? The `Optional -` prefix
   suggests not, but verdict #8 is described as blank required fields and we
   would rather not find out.
3. When a run errors, what happens to the checkbox? Does it reset, so a record
   cannot retry forever in silence?

## What I could not verify

The YSWS guidelines are behind authentication and there is no logged-in browser
session in this environment. Every guideline claim here comes from an earlier read
in this run, when a session existed, quoted in `CONTEXT.md` R2, R14, R15 and R17.
Logged as Q1.

What I did verify tonight, read only against the Airtable API: all 39 column
definitions, the three formula fields, the checkbox, and the record's own values.

## Not defects, recorded so they are not rediscovered

- `Optional - Override Hours Spent Justification` being blank is expected. See
  R17.
- The record's own PII is not written down in this repo. Only its shape is.
