# What Ari sends in `review` after the seconds change

Written 2026-10-06, the day after Ari's October 5 14:00 EDT release.

## Short answer

The dangerous scenario in the brief did not happen.

- `review.approved_hours` still exists and is still **hours**, rounded to one decimal.
- `review.approved_minutes` still exists and is still **minutes**, whole minutes.
- Ari added `review.approved_seconds` (whole seconds) and `review.seconds_breakdown`. Both are new.
- The SDK `@hackclub/ari@0.1.1` is stale, and there is no fix in flight.

Nothing was removed from the outbound payload. The old fields are now derived views of the seconds
figure and kept for compatibility, which is what Santi meant by "this should not break old
integrations."

## 1. Do `approved_hours` and `approved_minutes` still exist, and in what unit?

Both exist. Neither carries seconds.

Citation, Ari's own documentation source at `hackclub/ari`, `src/routes/docs/webhooks/rows.ts`
lines 156 and following, the `legacyTimeFields` table:

| field | meaning as documented |
| --- | --- |
| `approved_minutes` | `floor((approved_seconds + 30) / 60)`, so seconds rounded to the nearest whole minute, half a minute rounding up |
| `approved_hours` | `approved_minutes / 60`, rounded to one decimal place |

The same file, `src/routes/docs/webhooks/sections/OutboundSections.svelte` lines 61 to 73, states it
in prose: "Ari settles approved time in whole seconds. `review.approved_seconds` and
`review.seconds_breakdown` carry the exact figures... The older `approved_minutes`,
`approved_hours`, and `minutes_breakdown` keep their names, positions, and meaning. They are
rounded views of the seconds, kept so existing integrations do not have to change."

The payload builder confirms the same in code rather than prose.
`src/lib/server/outboundPayload.ts`:

```ts
// frozen wire field, one decimal: 60 minutes in an hour
const wireHours = (minutes: number): number => Math.round((minutes / 60) * 10) / 10;   // line 89

// version 3: the legacy fields are derived from the settled seconds
function secondsTimeFields(totalSeconds: number, sources: SourceSeconds | undefined) {   // line 99
	return {
		approved_minutes: toLegacyMinutes(totalSeconds),      // line 101
		approved_hours: toLegacyHours(totalSeconds),          // line 102
		approved_seconds: totalSeconds,                       // line 103
		...
	};
}

// versions 1 and 2: the minute fields are the settlement, seconds only restate them
function minutesTimeFields(...) {                            // line 114
	return {
		... {
			approved_minutes: totalMinutes,                   // line 121
			approved_hours: wireHours(totalMinutes),           // line 122
			approved_seconds: minutesToSeconds(totalMinutes)   // line 123
		}
	};
}
```

The two rounding helpers are in `src/lib/time.ts`:

```ts
export const toLegacyMinutes = (seconds: number): number =>
	Math.floor((assertSeconds(seconds) + 30) / 60);           // line 147

export const toLegacyHours = (seconds: number): number =>
	Math.round((toLegacyMinutes(seconds) / 60) * 10) / 10;     // line 150
```

So `toLegacyHours` literally divides by 60. If `approved_hours` were carrying seconds, this
function would not be named `toLegacyHours` and would not exist in that shape.

Field order on the wire is `approved_minutes`, `approved_hours`, `approved_seconds`,
`minutes_breakdown`, `seconds_breakdown`, and Ari says that order is part of the contract.

## 2. Is there a new field for approved time? Name and unit

Yes, two.

- `review.approved_seconds`, an integer, whole seconds, the exact figure after any reviewer
  reduction. Ari's docs call it "the exact figure and the one new integrations should read"
  (`src/routes/docs/webhooks/outboundFields.ts` lines 76 to 79).
- `review.seconds_breakdown`, an object of integer `hackatime`, `journals`, `lapse`, and `program`,
  summing exactly to `approved_seconds` (same file, lines 82 to 85).

Every `collaborators[]` entry carries the same two fields per person, in the same position.

Field presence rules, from `outboundFields.ts` line 73:

- Present on every decision event (`review.approved`, `review.changes`, `review.rejected`).
- Absent on `review.reverted` and `review.requeued`.
- Present whenever `approved_minutes` is present.
- Automatic system decisions carry zeroed `approved_minutes`, `approved_hours`, and
  `approved_seconds`, and no breakdowns at all.

## 3. What does `minutes_breakdown` look like now?

Unchanged, and it is not the reliable one any more.

Still an object of whole minutes across the same four sources (`hackatime`, `journals`, `lapse`,
`program`). What changed is how it is computed: it is now `approved_minutes` split across those four
sources *in proportion to their seconds*, so the slices always sum to `approved_minutes` but each
slice is rounded as part of the split. A slice can therefore be a minute off from its seconds slice
divided by 60. Ari says so explicitly in `outboundFields.ts` lines 82 to 85.

The reliable pair is `approved_seconds` plus `seconds_breakdown`.

## 4. Is SDK 0.1.1 wrong right now?

Yes. Its types describe the pre-change contract and omit the new fields.

`node_modules/@hackclub/ari/dist/types.d.ts` lines 121 to 125 and 148 to 152:

```ts
approved_minutes?: number;
approved_hours?: number;
minutes_breakdown?: AriMinutesBreakdown;
```

No `approved_seconds`, no `seconds_breakdown`. `hackclub/ari.js` `src/types.ts` on `main` is the same
and still carries `unified_db_record` and the old `time_evidence`, `supporting_evidence`,
`hours_reasoning`, `additional_justification` justification fields, all of which Ari has dropped or
stopped collecting.

Nothing is in flight:

- `hackclub/ari.js` has one branch, `main`, at commit `d6c5f18` ("release: v0.1.1", 2026-08-29).
- Open pull requests: none. Open issues: none.
- npm has `0.1.0` and `0.1.1` only, last published 2026-09-08.

There is no unreleased fix, no open issue, and no branch. Until a release lands, the types have to be
widened locally.

The runtime is fine, though. The SDK's webhook parser returns the parsed JSON body untouched for
known events (`node_modules/@hackclub/ari/dist/webhooks.js` lines 80 to 86), so
`approved_seconds` and `seconds_breakdown` are present on the object at runtime even though the type
does not declare them. This is a typing problem, not a data problem. Only `review.approved`
through `review.rejected` matter here; the event names did not change.

## 5. What to change, and the argument

Read the seconds field first and keep the minute and hour fields only as fallbacks.

```ts
function approvedHoursFrom(review: {
  approved_seconds?: number | null;
  approved_minutes?: number | null;
  approved_hours?: number | null;
}): number | undefined {
  const seconds = review.approved_seconds;
  if (seconds != null && Number.isFinite(seconds) && seconds > 0) {
    return seconds / 3600;                      // exact, and the unit is never in doubt
  }
  const minutes = review.approved_minutes;
  if (minutes != null && Number.isFinite(minutes) && minutes > 0) {
    return minutes / 60;                        // legacy shape, still minutes
  }
  const hours = review.approved_hours;
  if (hours != null && Number.isFinite(hours) && hours > 0) {
    return hours;                               // last resort, already hours
  }
  return undefined;
}
```

Why this ordering:

1. **The unit stops being a question.** `approved_seconds` is named for its unit and is documented
   as an integer count of seconds. There is no `/60` guess anywhere in the path that can be wrong
   about what it is dividing.
2. **It is exact.** `approved_hours` is rounded to one decimal, so it can be off by up to three
   minutes. `approved_seconds / 3600` is not rounded at all. For a program paying real credits, the
   rounded field was always the wrong one to read first, even before this release.
3. **The fallbacks are correct today, not just plausibly correct.** `approved_minutes` is documented
   as minutes and implemented as `floor((seconds + 30) / 60)`. Dividing by 60 is right. Keeping the
   fallback costs nothing and covers a redelivery of a review decided before Ari settled in seconds,
   which reports `approved_seconds` as its old minute value times 60 and so is handled by the first
   branch anyway.
4. **It degrades toward underpayment, never overpayment.** Every branch has to produce a positive
   finite number or the award is skipped and the webhook is logged. A missing or renamed field
   results in zero credits and a visible audit entry, which is the survivable direction.

Two things to keep or add alongside it:

- **Read `decision` before crediting anything.** Ari's docs are explicit that `review.changes` and
  `review.rejected` still carry the time the reviewer settled while deciding. The route already
  switches on `event.event`, so this holds as long as the seconds branch stays inside the
  `review.approved` case.
- **A plausibility ceiling, but a much higher one than 24.** See below.

## A problem with the guard as it currently stands in the working tree

`app/api/webhooks/ari/route.ts` on `main` is unmodified, but the working tree has an in-flight change
from another agent setting `MAX_PLAUSIBLE_APPROVED_HOURS = 24` with tests in
`lib/ari-hours-guard.test.ts`. Against the real contract that guard is now wrong in the other
direction. Ari's own documentation example is an award of 33 hours:

```json
"review": {
  "approved_minutes": 1980,
  "approved_hours": 33,
  "approved_seconds": 118792,
  ...
}
```

A 24 hour ceiling silently pays zero for any real award above 24 hours. That is an underpayment
with no log line explaining it, which is the failure mode the ceiling was added to avoid. Whoever
made that change should be told the unit question is settled and the ceiling can go back up to
`MAX_REVIEWABLE_HOURS` (2000, in `lib/constants.ts`), or somewhere near it. If a ceiling is kept at
all, it should be well above anything a single review can plausibly award and it should log when it
trips.

## The one change that is genuinely breaking, and it does not affect this repo

Ari dropped `review.justification.unified_db_record` from every delivery, resends included. That is
the thing Santi flagged in Slack as the one thing that would break, and he was right. It does not
touch us: `reviewerJustification` in the route only reads `technical_features` and
`hackatime_projects`, both of which are still sent. YSWS is the consumer that has to care.

Two more removals from `review.justification`, sent only for reviews recorded before the change and
then confirmed or resent: `time_evidence`, `supporting_evidence`, `hours_reasoning`,
`additional_justification`. Also not used here.

## Outbound direction, for completeness

We send `maker.program_hours` (`lib/ari.ts` line 204) and journal lengths in minutes
(`lib/ari-journals.ts` line 139). Both still work exactly as before. Ari documents
`program_seconds` and `journals[].seconds` as the new forms, with `program_seconds` taking
precedence when more than one is sent, and the older fields stored as minutes times 60 seconds. No
change is required, and switching later is safe because the legacy path is explicitly preserved.

Note that the old top-level `hours` field on ingest is now ignored outright, described in Ari's docs
as "a leftover field." We never sent it.

## Provenance and confidence

Source of truth is Ari's own repository, public as of 2026-10-05, read on `main`:

- `https://github.com/hackclub/ari`, single commit `b0c1bf6` ("hi there!", 2026-10-05T19:58:13Z).

That is a caveat worth stating plainly: Ari's public repo is one squashed commit made public the day
after the release, so there is **no individual commit that made the seconds change**. The commit
history route is unavailable. What is available is the full current source and the full current
docs, which agree with each other on every point above, including a contract test with hardcoded
expected JSON in `src/lib/server/outboundVersion3.test.ts`:

```
'"approved_minutes":121,"approved_hours":2,"approved_seconds":7288,'
'"minutes_breakdown":{"hackatime":90,"journals":30,"lapse":1,"program":0},'
'"seconds_breakdown":{"hackatime":5429,"journals":1830,"lapse":29,"program":0}'
```

7288 seconds, 121 minutes, 2 hours. The seconds field is the source and the other two are derived.

`hackclub/ari-webhooks` is not public. The 404 on that path is expected; Ari's README says the Go
service lives at `github.com/hackclub.com/ari-webhooks`. The Go service sends the queued payload but
does not build it, so the payload shape is fully determined by `outboundPayload.ts` above and reading
the Go source would not change any answer here.

Slack, read only, nothing posted:

- `#hq-ari-embassy` (`C0BAHA31BPW`), santi's announcement thread on `1791082140.837589` and all 13
  replies.
- Santi never posted the specifics he promised. The only later channel traffic is Ari being offline
  for maintenance at `1791228254.824259` and the repo going public at `1791230343.390199`. Searches
  for "seconds", "approved_seconds", "breaking", "2 PM EDT", and "October 5" turned up nothing
  beyond the announcement thread and unrelated conversation.
