# Motion, responsiveness and perceived-speed audit

Date: 2026-10-09. Branch: `motion-polish`. Read-only pass, no code changed.

Stack: Next.js 16.3.8 (App Router), React 19.3, Tailwind v4, `@base-ui/react`,
`tw-animate-css`, `motion@13` (installed, used by exactly one component).

## How the site is built today

Two animation systems that do not talk to each other:

| Layer | Components | Mechanism |
| --- | --- | --- |
| Public site (`/`, `/me/*`, `/recipient/*`) | `.pix-*`, `.gl-*`, `.boarding-*`, `.jrnl-*`, `.govuk-*` | Hand-rolled CSS keyframes and `data-*` toggles |
| Console (`/admin`, `/dashboard`) | `components/ui/*` | `tw-animate-css` + Base-UI `data-open:` / `data-closed:` |

Motion tokens are the clearest gap: there are **zero** `--duration-*` or
`--ease-*` custom properties in the repo. `app/globals.css` alone carries 46
`transition` shorthands, 9 `@keyframes` blocks and 10 `animation` shorthands,
every duration hand-typed. Tailwind's own defaults fill the gaps, which is why
`duration-150` and the hand-written `.me-tabs__indicator` share the same
`cubic-bezier(0.4, 0, 0.2, 1)` by coincidence rather than by intent.

## 1. Slow or janky interactions

### 1a. Navigation is completely silent

No `loading.tsx` exists in `app/(site)/` — the only one in the repo is
`app/(admin)/admin/shop/fulfillment/loading.tsx`. There is no `useLinkStatus`
usage, no navigation progress, and no `template.tsx`. Every `<Link>` fires a
navigation that shows nothing until the RSC payload lands.

The three `/me` tabs (`Home`, `Shop`, `Leaderboard`) are the hottest path.
`/me` can take up to 10s because `lib/hackatime.ts` fans out one
`getSingleProjectStats` request per linked project against Hackatime with a
10s inherited default timeout. The tab indicator glides when the new page
arrives (`MeTabs`), but the content beneath hard-cuts, and nothing indicates
the wait. `components/console/sidebar-command.tsx:49` closes its dialog and
then leaves ~0.5–2s of dead air.

### 1b. Buttons that show nothing on press

`.boarding-open` (`app/(site)/me/boarding-pass.css:26-32`) is a full-bleed
absolutely-positioned `<button>` covering the entire project card — the
primary object on `/me` — with no `:hover`, no `:active`, no transition. The
card looks like a static ticket and behaves like a link.

Repo-wide, only `.govuk-button` and `button.tsx` have an `:active` state. The
`gl-btn-*` family (`globals.css:2066-2195`) has hover and focus but no active.
`.gl-btn-danger` backs **Delete project**, so the most destructive control on
the page has no press feedback at all.

`components/ui/card.tsx` has no hover anywhere. `dropdown-menu.tsx` items use
`focus:` only, so on a mouse the menu items give no response. `select.tsx` has
a hover only in dark mode.

### 1c. Async actions with no pending state

Seven, in priority order:

1. `app/(site)/me/ProjectCard.tsx:390-425` — Delete project. No `pending`, no
   `disabled`. Double-click is a double-delete.
2. `app/(site)/me/JournalEntryRow.tsx:76-92` — Delete journal entry. Same.
3. `app/(site)/me/journal/page.tsx:95-101` — Disconnect Lapse, a native POST.
4. `app/(site)/recipient/[token]/_components/RecipientStep.tsx:128` — the review
   submit's `disabled={state?.pending}` is dead code; the caller passes
   `{ error }` only (`:602`). The button never disables and double-submit is
   live.
5. `RecipientStep.tsx:229-242` plus five Skip buttons — `pending` is never set.
6. `app/(site)/me/MessageEnvelope.tsx:112-126` — "Edit your project".
7. `NewProjectButton.tsx:14-18` — `router.push('/me?ship=1')` unawaited, no
   `useTransition`.

Also: `StartNowButton.tsx` and `components/auth/sign-in-button.tsx` disable on
pending but never change their label, so the button looks idle while working.

### 1d. Layout jump on pending labels

Ten buttons swap their label and change width. Worst is
`app/(site)/me/shop/BuyItemForm.tsx:199`, where `Confirm order for 12 ⬛`
collapses to `Ordering…`. Others: `Feedback.tsx:96,104`, `ProjectForm.tsx:409,417`,
`LogComposer.tsx:224`, `WelcomeForm.tsx:114`, `MessageEnvelope.tsx:142`,
`InlineImageButton.tsx:55`, `LapsePicker.tsx:260`, `bulk-bar.tsx:107`,
`BatchesClient.tsx:130`.

## 2. Layout shifts (CLS)

**`--site-header-h` is the big one.** `app/components/HeaderHeightProbe.tsx`
measures the fixed header and writes the value as a CSS custom property, but
`app/components/SiteMain.tsx:23`, `app/(site)/me/layout.tsx:12` and
`app/not-found.tsx:18` all fall back to a hardcoded `48px`. The real header is
80px on mobile (`py-1` + a 72px logo) and 104px on desktop (`md:py-4`). So
`main`'s padding jumps 32px or 56px at hydration on every page.

**Scrollbar removal.** `app/components/HeaderBehavior.tsx:46` and
`lib/scroll-lock.ts:31` set `overflow: hidden` on `html`/`body`. There is no
`scrollbar-gutter: stable` anywhere in the repo, so opening any overlay removes
the scrollbar and reflows the whole page horizontally.

**Images with no reserved box.** `admin/projects/[id]/page.tsx:162` uses only
`max-h-32`, so the box is 0×0 until decode. `JournalEntryRow.tsx:151` sets
`h-28` with no width inside a `flex-wrap` list, so the box grows horizontally
on load. `ImageUpload.tsx:64`, `RecipientStep.tsx:104` and
`console/image-upload.tsx:53` size by class only.

**Fonts reflow after swap.** `AutoGrowTextarea.tsx:55` explicitly listens for
`document.fonts` `loadingdone` and resizes; `MeTabs.tsx:106` re-measures on
`document.fonts.ready`. Both are the same root cause: text metrics change
under them.

**`PassportLogoIntro`** hides the header wordmark via
`body:has(.logo-intro-passport) .header-glider { opacity: 0 }` and only injects
its image after a `requestAnimationFrame`, with a 2.6s failsafe. The header logo
area is empty for up to 2.6s on every non-landing navigation. The element is
`position: fixed` so it causes no CLS, but the blank header reads as jank.

**Four `<Suspense>` boundaries with no fallback** — `app/(dashboard)/layout.tsx`
at `:128`, `:140`, `:170` and `app/auth/popup-close/page.tsx:56`. These render
absolutely nothing while suspended.

## 3. Long tasks and forced reflow

`components/ui/sidebar.tsx` transitions `width` (`:213`), `left/right/width`
(`:225`) and `margin` (`:394`) at `duration-200`, and `transition-all` on the
rail (`:283`). Those are per-frame reflows. `sheet.tsx:56` uses an unqualified
`transition`, which is `all`.

`MeTabs` re-measures on every font-ready and on a `ResizeObserver`, then writes
`left`/`width` inline. That is necessary for a travelling indicator, but the
`.me-tabs__indicator` CSS at `globals.css:1443` transitions **`width`**
alongside `transform`, so every tab change reflows.

`app/components/PassportLogoIntro.tsx:74-111` — the `pp-in` keyframe animates
`top`, `left` and `width` across five stops over 1.9s. That is the worst
reflow-per-frame in the repo.

## 4. Motion on layout properties

| Location | Property | Note |
| --- | --- | --- |
| `app/globals.css:1443` | `width` | tab indicator; should be `scaleX` |
| `app/globals.css:2352` | `visibility` | mobile menu, 0.7s |
| `app/components/PassportLogoIntro.tsx:74-111` | `top`, `left`, `width` | `pp-in`, 1.9s |
| `components/ui/sidebar.tsx:213,225,283,394,469` | `width`, `left`, `right`, `margin`, `padding`, `all` | console |
| `components/ui/sheet.tsx:56` | `all` | console |
| `components/ui/button.tsx:6`, `tabs.tsx:60`, `badge.tsx:7` | `all` | `transition-all` |

`boarding-land` (`globals.css:3635`) animates `box-shadow` spread, which
repaints each frame rather than reflowing, but is still expensive.

## 5. `transition: all`

Four Tailwind occurrences, all unbounded, all in `components/ui/`:
`button.tsx:6`, `tabs.tsx:60`, `sidebar.tsx:283` (`transition-all ease-linear`),
`badge.tsx:7`. Zero in CSS.

## 6. Places the UI waits for the network before reacting

All of §1c plus: `use-popup-sign-in.ts:90` awaits `getSession()` *before*
`window.open` at `:96`, so mobile treats it as non-user-initiated and blocks
the popup. Deliberate delays over 150ms, all non-input:
`MadeWith.tsx:52` (2500ms rotate interval), `PassportLogoIntro.tsx:49` (2600ms
failsafe), `TicketStub.tsx:41` (420ms tear, intentional),
`MeTabs.tsx:162` (420ms trail clear), `use-popup-sign-in.ts:76` (800ms poll),
`Scramble.tsx:65` (700ms). **No debounce exists anywhere in client code** — the
brief's concern about over-150ms debounces does not apply to this repo.

## 7. Flashes of unstyled or empty content

`FadeIn.tsx:17` renders `opacity-0` for one frame then plays `fadeInUp` — space
reserved, so no CLS, but a one-frame blank on the landing hero.
`ProjectForm.tsx:222` swaps the Hackatime field for a text line while loading,
which shifts the form. `ShopItemCard.tsx:36` reserves an `aspect-square` box
that shows "No picture yet". `app/(site)/me/page.tsx:40` and four sibling
pages `return null` when there is no user, giving a blank page inside the
header/footer chrome.

## 8. Images and fonts that pop in late

`sizes` is set on **zero of the seven** `<Image>` sites. Without it Next
generates a `100vw` srcset, so `ShopItemCard.tsx:59` (declared 600×600, grid
slot ~350px) and the two 1510×590 logos (`Header.tsx:34`, `(site)/page.tsx:28`,
rendered 72px and 44px tall) can all fetch a wildly oversized source.

`next.config.ts:76-92` sets no `formats`, so AVIF is never served; no
`qualities`, no `deviceSizes`, no `minimumCacheTTL`.

Fonts: nine families, all with `display: swap`, all preloaded — fourteen font
files on every route, including `--font-silkscreen` and `--font-departure`,
which have **no consumer anywhere**. `--font-pixel-hackers` and
`--font-silkscreen` set `adjustFontFallback: false` (`app/layout.tsx:57`, `:92`)
and fall back to generic `fantasy` / `monospace`, so both reflow hard on swap.
`.font-hc` (`globals.css:317`) falls back to Georgia at `text-5xl`–`text-7xl` on
the landing hero.

Only one image in the whole repo has an error fallback: the
`LeaderboardAvatar` added in `a9754bf`.

## 9. Buttons/links with no feedback

Full list is long; the shapes that matter are: `.boarding-open` (the whole
project card), `.gl-btn-*` (no `:active`), `.mi-row` (`inbox.css` has zero
transitions in 116 lines), leaderboard `<li>`, journal `<li>`, `.jrnl-lapse-card`
(focus-only, no hover), `ImageUpload.tsx:69` remove ×, `LapsePicker` chip ×,
`global-error.tsx:123` (unstyled `<button>`), and
`RecipientProgressTracker.tsx:28` (locked steps are `<Link href="#">` with no
hover at all).

## Priority order for the fix phases

1. **Motion tokens** — everything else is a consumer of these.
2. **Instant feedback** — press states, pending states without layout jump,
   double-submit guards. Highest frequency surfaces.
3. **Navigation and loading** — the single biggest perceived-speed win, since
   every tab switch is currently silent.
4. **Component motion** — dialog exit animation, card hover, tab content fade.
5. **CLS fixes** — header height, scrollbar gutter, image boxes.
6. **Reduced motion** — audit the new work, extend existing guards.
7. **QA** — throttled CPU, Slow 4G, three widths, light and dark.

## Found, not fixed

These surfaced during the audit and are out of scope for a motion pass.

- **`--font-discord` is referenced at `globals.css:3077,3090,3111,3117,3124`
  but never defined.** Those rules compute to an invalid `font-family` and
  inherit. The `.ship-*` classes they belong to have no JSX consumer, so this is
  dead CSS rather than a live bug.
- **`components/console/image-upload.tsx:54` falls back to
  `/placeholder.svg`, which does not exist in `public/`.** The empty state
  renders a broken-image glyph.
- **`public/passport.png` is a 2.0 MB 4032×3024 JPEG** displayed at 96×96 in
  `app/track/[token]/page.tsx:81`.
- **~45% of the motion rules in `globals.css` match no markup** (`.pix-btn`,
  `.start-now`, `.btn-game`, the whole `.faq-*` accordion, `.landing-float` with
  an unconditional `will-change: transform`, `.photo-collage*`, `.jrnl-submit`,
  `.pix-action`). `.pix-btn__pixel::after` at `:1326` references `--i`, which
  nothing sets, so its stagger delay is invalid at computed-value time.
- **`scripts/palette-lint.mjs:13` allowlists
  `app/(site)/landing/FaqList.tsx`, which does not exist.**
- **Auth rate limiting is ~6 sign-in attempts per 15 minutes**
  (`app/api/auth/[...nextauth]/route.ts:5`), which makes the mobile sign-in
  problem worse. Out of scope — auth is explicitly excluded.