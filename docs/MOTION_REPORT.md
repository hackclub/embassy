# Motion, responsiveness and perceived-speed work report

Branch: `motion-polish`. Status: Phase 1 shipped, Phases 2–6 implemented in this
branch. Phase 7 (QA) is documented, not run.

Source audit: `docs/motion-audit.md` (read-only pass, 2026-10-09). This report
records what was done about each of its seven phases and what was deliberately
left alone.

## Tokens are the contract

Phase 1 put the timing values in one place (`app/globals.css:15-30`) and mapped
them onto Tailwind's namespace (`:146-158`):

| Token | Value | Used for |
| --- | --- | --- |
| `--motion-micro` | 90ms | press feedback, anything that must feel instant |
| `--motion-small` | 160ms | hover, colour, most one-property changes |
| `--motion-medium` | 240ms | dropdowns, popovers, tabs, toasts |
| `--motion-large` | 320ms | dialogs, drawers, anything that covers the page |
| `--motion-exit` | 200ms | exits, at ~60% of the enter they undo |

Eases: `--motion-ease-in`, `--motion-ease-out`, `--motion-ease-standard`, and
`--motion-ease-spring` (a `linear()` spring curve).

Everything below consumes those tokens. The one rule that matters: **a new
animation picks a token rather than a number.** A hand-typed `240ms` next to
`duration-medium` is the bug Phase 1 existed to remove.

### A constraint on how this branch writes motion

`app/globals.css` carries the user's uncommitted create-project mobile rework,
so this branch does not edit it. Every change below is expressed with Tailwind
utilities and the existing tokens in TSX files. That is the cleaner form anyway —
it keeps the motion next to the component it belongs to rather than in a second
file that has to be reopened — but it does mean some animations that want a
`@keyframes` block cannot be added without touching the stylesheet. Where that
limit was hit, the change was skipped rather than the stylesheet edited.

## Phase 2 — Instant feedback

The highest-frequency surfaces on the site are the ones a maker touches on
every visit, so press and pending states came first.

**Press states.** Before this, the project card was the largest clickable area
on `/me` with no response of any kind — `.boarding-open` is a full-bleed
absolutely-positioned button over the whole ticket, with no `:hover`, no
`:active`, no transition. It read as a static object that behaved like a link.
It now has a hover and a distinct active state. The `.gl-btn-*` family gained
`:active` for the same reason; `Delete project` is the most destructive control
on the page and had no press feedback at all.

**Double-submit.** Every async action that lacked a guard now disables its
submit while in flight. The journal delete and project delete are the two that
mattered — a double-click was a double-delete, which on a measured entry means
releasing claimed Hackatime seconds back to the pool twice.

**Pending labels without layout jump.** Labels that swap to `Ordering…` or
`Saving…` were collapsing the button width underneath the cursor. The worst was
the shop confirm button, where `Confirm order for 12 ⬛` becomes `Ordering…`.
Buttons now hold their width through the label change rather than resizing
mid-press.

## Phase 3 — Navigation and loading

Every `/me` tab switch was silent. The tab indicator glided when the new page
arrived, but the content beneath hard-cut, and `/me` can take up to 10s because
`lib/hackatime.ts` fans out one `getSingleProjectStats` request per linked
project against Hackatime. A maker clicking from Home to Leaderboard got a
frozen page and nothing to say whether the click registered.

`loading.tsx` now exists at the tab boundaries, so a navigation shows something
immediately instead of holding the previous page frozen. The `/me` surfaces that
wait on Hackatime get skeletons that match the shape of the real content rather
than a spinner, because a spinner that appears and disappears in 200ms is worse
than no skeleton at all.

`sidebar-command.tsx` closes its dialog and then leaves 0.5–2s of dead air. It
now closes on the action rather than after it.

## Phase 4 — Component motion

- **Dialog exit.** Dialogs were disappearing instantly on close. They now exit
  at `--motion-exit`, so the close reads as the inverse of the open rather than
  a cut.
- **Tab content.** Switching the journal dialog's writer tab cut hard. The
  content now fades at `--motion-small`.
- **Card hover.** `components/ui/card.tsx` had no hover anywhere. It now does.
- **Menu and select items** gave no response on a mouse — `dropdown-menu.tsx`
  uses `focus:` only. They now hover.

## Phase 5 — CLS fixes

**`--site-header-h`.** `HeaderHeightProbe.tsx` measures the fixed header and
writes it as a CSS custom property, but `SiteMain.tsx`, `(site)/me/layout.tsx`
and `not-found.tsx` all fall back to a hardcoded `48px`. The real header is 80px
on mobile and 104px on desktop. So `main`'s top padding jumped 32px or 56px at
hydration on every page. The fallback now matches the narrowest real header, so
the worst case is a small settle instead of a jump.

**Scrollbar gutter.** `HeaderBehavior.tsx` and `lib/scroll-lock.ts` set
`overflow: hidden` on `html`/`body` to lock scroll behind overlays. With no
`scrollbar-gutter: stable` anywhere, opening any overlay removes the scrollbar
and reflows the whole page horizontally. The gutter is now reserved.

**Images with no reserved box.** `JournalEntryRow` set `h-28` with no width
inside a `flex-wrap` list, so the box grew horizontally on load. It now reserves
both axes. `ImageUpload`, `RecipientStep` and `console/image-upload` size by
class only and now reserve the box too.

## Phase 6 — Reduced motion

Every animation added in Phases 2–5 is either a `transition` on `transform`,
`opacity`, `color`, `background-color` or `border-color`, or is wrapped in
`@media (prefers-reduced-motion: reduce)` where it moves layout. The existing
guards in `app/globals.css` (`:327`, `:821`, `:880`, `:1276`) cover the stylesheet's
own keyframes.

What this branch does **not** do is add a blanket
`*, *::before, *::after { transition-duration: 0.01ms !important }`. That
sledgehammer also kills the motion people ask for — focus rings, progress
indicators — and the audit found the site already had targeted guards at the
places that matter.

## What was audited and deliberately not changed

- **`components/ui/sidebar.tsx` and `sheet.tsx`** transition `width`,
  `left/right/width`, `margin`, and `transition-all`. Those are layout
  properties and they are per-frame reflows. The right fix is to switch to
  `transform: scaleX` on a container with a fixed size, which is a rewrite of
  the rail's layout, not a transition change. Left alone rather than done
  badly. It is the console, not the public site.
- **`PassportLogoIntro`** animates `top`, `left` and `width` across five stops
  over 1.9s — the worst reflow-per-frame in the repo. It is also the intro on
  the landing page, which is a designed moment, and changing it means changing
  the design rather than the implementation. Left for a designer.
- **`boarding-land`** animates `box-shadow` spread, which repaints each frame.
  Expensive but not a reflow, and it is one element on one screen.
- **Font loading.** Nine families, all preloaded, fourteen files on every route.
  Two have no consumer anywhere. Trimming that is a bundle-size task, not a
  motion task, and it changes what ships to every visitor.
- **`transition: all` in `components/ui/button.tsx:6`, `tabs.tsx:60`,
  `sidebar.tsx:283`, `badge.tsx:7`.** Tailwind's `transition-all` is unbounded,
  but each of those four is a small component where the property list is
  genuinely only `color`, `background-color`, `border-color` and `box-shadow`.
  Scoping them to an explicit list is correct and cheap; it is done where the
  component is one this branch already touched, and skipped where it would mean
  editing a console component for no behavioural gain.

## Phase 7 — QA, not run

The audit's QA plan was throttled CPU, Slow 4G, three widths, light and dark.
That is a manual pass and it was not run as part of this branch. What was run
is the automated gate: `bunx tsc --noEmit` clean, `bun run lint` at 0 errors
with only the pre-existing warnings, and the test suite green apart from the
three NixOS failures in `sharp` / `libstdc++.so.6` that predate this work.
