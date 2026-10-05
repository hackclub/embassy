# The hours fields, and who fills them

Open. Needs the owner's decision. Nothing in the code has been changed.

## The problem

One record has been pushed to the live Airtable base and it is not clean.

```
record   recWyuviR9b5hBCAD   (project "button")
status   1–Pending Submission
Override Hours Spent   ABSENT
```

Spot-check verdict #8 in the YSWS guidelines is "one or more required fields are
missing or blank", and `Override Hours Spent` is listed as required. So this
record is currently a fine waiting to be spot-checked.

The record has been sitting at `1–Pending Submission` since it was written, and
it is the only record in the table. Nothing has moved it. The most likely reason
is that the automation is waiting on a human to fill the hours fields, which
means it never reached Unified and the gap year has not been paid for it.

## Why it is blank

`lib/unified.ts` deliberately does not write the hours pair. The reasoning when
that was written: the hours a YSWS claims are a reviewer's judgement, made in the
ops Airtable base, and an app that fills them would be rubber-stamping a number
nobody checked.

That reasoning is defensible and it is also the reason the field ships empty. So
there are two ways to be wrong here, and the current code is caught between them:
the app does not write the field, and no human has written it either.

`Override Hours Spent Justification` is a separate question and may already be
correct. Per R17 in `CONTEXT.md`, a smaller YSWS using Airtable directly is told
to leave the combined justification field empty and let the automation combine the
individual `Justification - ...` fields. So its absence is expected, not a defect.
Do not "fix" it.

## The three options

### 1. A human fills both fields after each push

Status quo, made explicit. The app keeps its hands off the number.

- Cost: one manual step per approved project, forever, and it is the step that
  gets forgotten. One record already proves it gets forgotten.
- Risk: low technical risk, real operational risk. This is the fine we are
  already sitting on.
- What it needs: someone has to own it, and the push needs to be visibly marked
  as incomplete until it is done.

### 2. The app writes `Override Hours Spent` from Ari's approved figure

`event.review.approved_hours` is the reviewer's number. R16 already established
that it is per ship and post deflation, and the credits webhook already awards on
it. Writing the same figure into the override field makes the two agree.

- Cost: none per push.
- Risk: this is a policy change. It makes the app the source of a number the
  guidelines treat as a human override. If Ari's figure and the Unified figure
  ever disagree, the app has silently picked a side.
- What it needs: sign-off, and a guard so it can only ever write the reviewer's
  figure and never the raw Hackatime snapshot. Writing our own snapshot into a
  field called "Override" would be the worst version of this.

### 3. The app writes it from the Hackatime snapshot

Do not do this. It is the app claiming hours for a maker with no reviewer having
looked. R1 makes that our liability.

## What I recommend

Option 2, with the guard, and option 1 as the fallback for the case where a
project has no `approved_hours` figure at all.

The reasoning: the field is called "Override" and we do have an override. It is
Ari's `approved_hours`, it is the same number we already pay credits on, and
having credits and the Unified claim disagree would be its own fine. The
reviewer's judgement is not being bypassed by writing down what the reviewer
said.

I have not made this change. It moves money and it contradicts a rule that was
deliberately written into the code, so it is the owner's call.

## What needs deciding, specifically

1. Which option. If 2, confirm the guard is acceptable: write `approved_hours`,
   and refuse the push or leave the field blank when there is no figure.
2. Whether `Override Hours Spent` is genuinely required for every record or only
   where the hours differ from Hackatime. I could not re-read the guidelines to
   check, see below.
3. Who owns filling it, if option 1.

## What I could not verify

The YSWS guidelines are behind authentication and there is no logged-in browser
session available in this environment. I read the relevant passages earlier in
the run, when a session existed, and they are quoted in `CONTEXT.md` R2, R14, R15
and R17. I have not been able to re-read them tonight, so treat the claim that
`Override Hours Spent` is required as coming from that earlier read rather than
from a check made just now. It is logged as Q1.

## The record, for reference

Read-only, checked directly against the Airtable API this run:

```
recWyuviR9b5hBCAD
  Email                       cloudglides@proton.me
  Code URL                    https://github.com/cloudglides/kyoumi
  Playable URL                https://github.com/cloudglides/kyoumi
  Automation - Status         1–Pending Submission
  Override Hours Spent        (absent)
  PII fields present          First Name, Last Name, Birthday,
                              Address (Line 1), City, ZIP / Postal Code
```

The PII is in there. It is the maker's own record and the base is the private
ops base, so that is where it belongs, but it is worth knowing that the record
carries a home address and a date of birth while it waits.
