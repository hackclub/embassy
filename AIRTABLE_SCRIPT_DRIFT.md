Airtable automation → Unified bridge: SUPERSEDED, do not deploy
==========================================================

STATUS: the repo copy of this script has been deleted. It should never be pasted
into Airtable. This file is kept because the reasoning matters more than the diff
it used to contain, and because the live automation is still running the old
version.

WHAT CHANGED, AND WHY
---------------------
This file used to hold a diff between the live Airtable automation and a
hardened copy at `airtable/ysws-submit-to-unified.js`, with instructions for
deploying the repo copy. **Those instructions were wrong**, and following them
would have failed every submission.

The YSWS Project Submission Guidelines (*Override Hours Spent Justification*,
March 2026) say:

  "For Smaller YSWS Using the Airtable Directly: don't put anything in the
   `Optional - Override Hours Spent Justification` field. The automation will
   combine your fields into the justification field in the Unified Database."

Our app already writes the individual `Justification - …` fields, which is exactly
that documented pattern. The repo script, by contrast, *required* the combined
field to be filled in — so pasting it would have made every record stop with an
explicit error. It was not merely stale; it was wrong in the direction that fails
closed for 100% of submissions.

There is also a maintained reference implementation: `hackclub/beest` is public,
runs beest.hackclub.com, and has a ~70-line Airtable→Unified push
(`backend/src/projects/project-airtable-sync.service.ts`). It strips empty fields
rather than sending nulls, and splits the HCA street address into
`Address (Line 1)` / `Address (Line 2)`. Ours was 407 lines. There was no case for
maintaining a worse copy of something that already works.

WHAT TO DO INSTEAD
------------------
1. **Use the app's own push.** `bun run push:unified <submissionId>`, or the
   "Push to Unified" button on `/admin/projects/[id]`. `pushFinalSubmission` in
   `lib/unified.ts` owns every validation, the idempotency claim, and the
   audit row. It is the path we test.

2. **Leave the live Airtable automation alone** unless someone deliberately
   decides otherwise. It is not broken — it is the old, less strict version. The
   app-side push is what we rely on.

3. If the Airtable automation genuinely has to stay current, port beest's
   behaviour rather than resurrecting ours: strip empty fields, and do not require
   the combined justification field.

WHAT THE OLD SCRIPT GOT RIGHT, IF ANYONE PORT IT
-------------------------------------------------
The validations below were correct and are worth preserving conceptually. All of
them now live in `lib/unified.ts` instead, with tests:

  - over-18 gate evaluated at push time (CONTEXT.md R3/R4)
  - Hackatime evidence triple required before pushing
  - private/reserved hosts refused for the Code URL
  - still-image extensions only for the screenshot
  - empty fields omitted rather than sent as null

Note that the live automation is the *unhardened* version, so it does **not**
enforce the first four. If the live automation is still the path by which records
reach Unified, that is a live gap — see Q10 in OPEN_QUESTIONS.md.
