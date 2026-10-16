# Maker tour on /me: design

Status: disabled. The tour is off by default behind
`NEXT_PUBLIC_MAKER_TOUR=true` while the flow is reworked. The code stays
as is. Approved 2026-10-15. Single onboarding for new makers: an interactive
driver.js spotlight tour on `/me`. Replaces the static `/welcome` steps,
which are reverted.

## Steps and flow

Five steps, all targeting live elements on `/me`:

1. New project. Targets `NewProjectButton`. Real action. Advances when the
   first project card appears in the grid.
2. First journal. Targets the new card's build-log entry point. Real
   action. Advances when the first journal entry lands.
3. Shipping. Targets the ticket stub. Tearing it is a demo: the submit
   dialog never opens, the stub resets itself, and the completed tear
   advances the tour to the help step. The seam pulses and the
   scissors bounce while the step is active. The Next button advances.
4. Getting help. Centered popover, no element target. Points at `#embassy`
   on Slack and passports@hackclub.com.
5. Done. Closes the tour and sets the dismissal flag.

Every popover shows progress dots and the house copy voice: sentence
case, no em dashes, plain words.

## Trigger and memory

The tour auto-starts when `/me` loads with zero projects and no
`embassy-tour-done` flag in localStorage. Skip, close, and done all set
the flag. Dismissal lives in the browser only; nothing is recorded
server-side. There is no manual entry point: the tour runs only on that
first visit. `/me?tour=1` forces a start regardless of the flag, for dev
replays and support. `scripts/reset-tour.ts --email=... [--apply]` wipes a
maker's projects, journals, and submissions back to zero; dry-runs without
`--apply`.

## Look and feel

driver.js overlay darkened with a blurred backdrop, popover styled
through a `tour-*` class in the existing token palette (GOV.UK colors,
no new hues). Keyboard flow comes from driver.js. Animation is off
under `prefers-reduced-motion`.

## Implementation notes

- driver.js 1.x: `driver({ steps })`, `drive()`, `destroy()`.
- Action steps use `waitForElement` so the tour follows re-renders, and
  `onNextClick` guards that stay on the step until the real data exists.
- The ship step uses plain Next, never `advanceOnClick`, so the stub
  cannot be torn by accident.
- Step definitions live in a pure module: targets, order, copy.
- Revert commit `39a2f91` (the `/welcome` steps) with `git revert`, so
  history stays intact and there is exactly one onboarding.

## Testing

- Unit test on the step-definition module: targets, order, copy.
- driver.js is mocked. No DOM library. Follows the existing
  `renderToStaticMarkup` test pattern where markup is asserted.
- Verify on the merged tree: `bunx tsc --noEmit`, `bun run lint`,
  `bun test --timeout 20000`, `bun run build`.
