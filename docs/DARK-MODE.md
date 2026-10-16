# Dark mode

The CSS and token half. Everything here lives in `app/globals.css`, in one
`.dark` block plus the few supporting declarations it needs. The toggle and the
`<html class="dark">` write live in `components/theme/`.

Measured the same way as `CONTRAST.md`, so the numbers cross-check against it:
WCAG 2.x relative luminance, `(L1 + 0.05) / (L2 + 0.05)`, alpha composited in
gamma-encoded sRGB. Two anchors that file already stands on and this one
reproduces exactly: `#1d70b8` on `#ffffff` is 5.17:1 and `#ffffff` on `#006b3f`
is 6.61:1.

## The mechanism

`@custom-variant dark (&:is(.dark *))` is already declared at the top of the
file, so the theme is a class on `<html>` and nothing else. `@theme inline` maps
every Tailwind colour onto a `var()`, and `inline` means the utility resolves
the variable at the element, so `--govuk-white` changing under `.dark` changes
`bg-govuk-white` on every page at once.

The consequence worth stating up front: **there is not one `dark:` variant in
the markup.** None was needed. The markup's 121 `bg-govuk-white` /
`text-govuk-text` pairs, 70 `text-govuk-black` labels, 35 `text-govuk-blue`
links, 75 `text-govuk-grey-4` hints and 24 `border-govuk-border` rules all flip
because the token behind them flips. That is the whole design constraint: the
theme had to be expressible as token overrides only, with no per-component work.

There is deliberately no `prefers-color-scheme` fallback. An automatic fallback
and an explicit toggle fight each other: the reader who picks light has to win
every time, and a media query cannot express that a choice was made.

## The idea: swap the poles, climb the accents

`--govuk-black` and `--govuk-white` are the two poles, and 26 + 21 + 6 usages
treat them as an invertible pair (a black band under white ink, a white plate
under black ink). So the ground becomes GOV.UK's own black and the ink becomes
GOV.UK grey-1:

- `--govuk-white`: `#ffffff` to `#0b0c0c`. The page ground. `app/layout.tsx`
  hardcodes `bg-govuk-white` on `<body>`, and this is the only thing that makes
  that line correct in dark mode.
- `--govuk-black`: `#0b0c0c` to `#f3f2f1`. Not pure white: 17.52:1 is far past
  AA either way, and the softer value stops a long dark page from glaring.

Because both halves of every pair move together, the pairs that were already
correct stay correct with no work: the GOV.UK black header band becomes a light
band with dark text, the black badge becomes a light chip, the outlined
secondary button becomes a dark plate with a light keyline, `.govuk-panel`
becomes a light panel with dark text. Same for `.journal-markdown pre`, which
becomes a light code block on a dark page. That is the correct inversion, not a
compromise.

The accents do not swap, they climb, and this is the one idea that carries the
rest of the work. On the dark sheet the ground **is** the light mode's ink. So a
pair that used to be dark-ink-on-accent is now the same accent under the same
ink, and if you move the accent's lightness to the right place both directions
land on the same ratio:

| Accent | Light | On the dark sheet | As text on the sheet | As a fill under the sheet ink |
| --- | --- | --- | --- | --- |
| green | `#006b3f` | `#2f9e6b` | 5.81:1 | 5.81:1 |
| blue | `#1d70b8` | `#6ea8dc` | 7.74:1 | 7.74:1 |
| red | `#d4351c` | `#f4796a` | 7.27:1 | 7.27:1 |
| yellow | `#ffdd00` | `#ffdd00` | 14.55:1 | 14.55:1 |

The symmetry is the proof that the values are right, not a coincidence to be
tuned around. Each is the same hue as its light counterpart to within 3 degrees
(green 155 to 152, blue 208 to 208, red 8 to 7), so this is the same brand, not
a second palette.

This also fixes a real problem in the starting point: `#1d70b8` is only
**3.79:1** as text on `#0b0c0c`, which fails AA for the 35 link rules that use
it. It has to move whether or not dark mode is elegant.

### Where one token cannot do both jobs

`bg-govuk-green text-govuk-white` is the maker-facing success button in nine
places, and `bg-govuk-red text-govuk-white` is the error pill in two. Both need
the accent to be a fill *and* legible as text, and the first table shows both
satisfied, so no split is needed there.

The hover shades cannot do both. `--govuk-green-dark` is `#004e2d`, which is
**1.98:1** under the sheet ink. Keeping it would mean a hover state whose label
disappears. So in dark mode the hover moves **up** the ramp instead of down:
`--govuk-green-dark` becomes `#5cc48f` at 9.09:1, `--govuk-red-dark` becomes
`#ff9c8f` at 9.70:1, and `--govuk-blue-hover` becomes `#a3c9ec` at 11.31:1.

This is why hover states go *darker* on white and *lighter* on black: a state
has to move toward the end of the ramp that separates it from the resting
colour, and the end flips with the ground. It is the only place in this file
where a token's name stops describing its behaviour, which is worth knowing
before someone "fixes" it back.

## Every token overridden

### GOV.UK

| Token | Light | Dark | Why |
| --- | --- | --- | --- |
| `--govuk-white` | `#ffffff` | `#0b0c0c` | The page ground. Also the ink on every accent fill, which is why it is the dark end. |
| `--govuk-black` | `#0b0c0c` | `#f3f2f1` | The ink. Also the hard-shadow and focus-ring edge in 24 places. |
| `--govuk-grey-1` | `#f3f2f1` | `#1c1c1c` | Subtle surface (35 `bg-govuk-grey-1` rules). One step off the sheet, by design barely visible on its own. |
| `--govuk-grey-2` | `#cecece` | `rgb(255 255 255 / 24%)` | Structural rules, 27 `border-govuk-grey-2` rules, the timeline line, the inset bar. |
| `--govuk-border` | `#cecece` | `rgb(255 255 255 / 24%)` | Same role and same value as grey-2, because it is the same value in light mode. |
| `--govuk-grey-4` | `#484949` | `#b1b4b6` | Secondary text, 75 rules. |
| `--govuk-blue` | `#1d70b8` | `#6ea8dc` | Links and focusable blue. Light value fails on the dark sheet at 3.79:1. |
| `--govuk-blue-hover` | `#0f385c` | `#a3c9ec` | Hover moves up the ramp. |
| `--govuk-green` | `#006b3f` | `#2f9e6b` | The brand accent, hue held. |
| `--govuk-green-dark` | `#004e2d` | `#5cc48f` | Hover, so it moves up the ramp. |
| `--govuk-red` | `#d4351c` | `#f4796a` | Errors, hue held. |
| `--govuk-red-dark` | `#942514` | `#ff9c8f` | Hover, same reason as green. |
| `--govuk-yellow` | `#ffdd00` | `#ffdd00` | Restated, not changed. Already at the top of the ramp. |
| `--govuk-focus` | `#ffdd00` | `#ffdd00` | Restated. The GOV.UK focus colour is not a theme choice. |
| `--govuk-warning-wash` | `#fff3cd` | `rgb(255 221 0 / 12%)` | New. Was a hardcoded literal in three rules. |
| `--govuk-success-wash` | `#e8f5e9` | `rgb(47 158 107 / 14%)` | New. Was a hardcoded literal. |
| `--govuk-alert-wash` | `#fdf3f4` | `rgb(227 63 84 / 14%)` | New. Was a hardcoded literal in two rules. |
| `--govuk-accent-ink` | `#0b0c0c` | unchanged | New, and deliberately never flips. See the focus section. |
| `--console-shadow` | black drop shadow | inset hairline + deep black | New; `--shadow-console` points at it so it can flip. |

### shadcn primitives

These were stock shadcn: a neutral grey ramp unrelated to GOV.UK, so
`bg-background`, `bg-card`, `bg-muted` and `bg-govuk-white` each landed on a
slightly different neutral and every elevation read as a separate brand. They
are now pinned to the GOV.UK dark values, written as hex so the two systems
cannot drift apart. The light-to-dark *relationships* are preserved rather than
the stock ones: primary stays the highest contrast block on the page, muted
stays the quietest surface.

| Token | Light | Dark (was stock shadcn) | Dark (now) |
| --- | --- | --- | --- |
| `--background` | `oklch(1 0 0)` | `oklch(0.145 0 0)` | `#0b0c0c` |
| `--foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | `#f3f2f1` |
| `--card` | `oklch(1 0 0)` | `oklch(0.205 0 0)` | `#1c1c1c` |
| `--card-foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | `#f3f2f1` |
| `--popover` | `oklch(1 0 0)` | `oklch(0.205 0 0)` | `#242424` |
| `--popover-foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | `#f3f2f1` |
| `--primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` | `#f3f2f1` |
| `--primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` | `#0b0c0c` |
| `--secondary` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` | `#242424` |
| `--secondary-foreground` | `oklch(0.205 0 0)` | `oklch(0.985 0 0)` | `#f3f2f1` |
| `--muted` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` | `#242424` |
| `--muted-foreground` | `oklch(0.556 0 0)` | `oklch(0.708 0 0)` | `#b1b4b6` |
| `--accent` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` | `#2f2f2f` |
| `--accent-foreground` | `oklch(0.205 0 0)` | `oklch(0.985 0 0)` | `#f3f2f1` |
| `--destructive` | `oklch(0.577 0.245 27.325)` | `oklch(0.704 0.191 22.216)` | `#f4796a` |
| `--border` | `oklch(0.922 0 0)` | `oklch(1 0 0 / 10%)` | `rgb(255 255 255 / 24%)` |
| `--input` | `oklch(0.922 0 0)` | `oklch(1 0 0 / 15%)` | `rgb(255 255 255 / 36%)` |
| `--ring` | `oklch(0.22 0 0)` | `oklch(0.556 0 0)` | `#a6a6a6` |
| `--chart-1` | `oklch(0.87 0 0)` | `oklch(0.87 0 0)` | `#f3f2f1` |
| `--chart-2` | `oklch(0.556 0 0)` | `oklch(0.556 0 0)` | `#b1b4b6` |
| `--chart-3` | `oklch(0.439 0 0)` | `oklch(0.439 0 0)` | `#949494` |
| `--chart-4` | `oklch(0.371 0 0)` | `oklch(0.371 0 0)` | `#7d7d7d` |
| `--chart-5` | `oklch(0.269 0 0)` | `oklch(0.269 0 0)` | `#6b6b6b` |
| `--sidebar` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` | `#1c1c1c` |
| `--sidebar-foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | `#f3f2f1` |
| `--sidebar-primary` | `oklch(0.205 0 0)` | `oklch(0.488 0.243 264.376)` | `#f3f2f1` |
| `--sidebar-primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.985 0 0)` | `#0b0c0c` |
| `--sidebar-accent` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` | `#2f2f2f` |
| `--sidebar-accent-foreground` | `oklch(0.205 0 0)` | `oklch(0.985 0 0)` | `#f3f2f1` |
| `--sidebar-border` | `oklch(0.922 0 0)` | `oklch(1 0 0 / 10%)` | `rgb(255 255 255 / 24%)` |
| `--sidebar-ring` | `oklch(0.708 0 0)` | `oklch(0.556 0 0)` | `#a6a6a6` |

Three of those deserve their reasoning:

- `--sidebar-primary` was a saturated blue that appears nowhere else in the
  product. It is now the same high-contrast block as `--primary`, which is the
  relationship light mode already had.
- `--border` and `--input` are deliberately different. `*` inherits
  `border-border`, so a card edge and a GOV.UK table rule have to be the same
  colour or the console and the marketing pages read as two products. But a card
  edge is decoration and can be quiet (2.08:1 is fine), while a form field's
  border is the only thing that says "this is a control" and has to clear 3:1 on
  its own (SC 1.4.11). 24% white gives 2.08:1 and does not; 36% white gives
  3.26:1 and does.
- `--ring` is chosen **after** the alpha, not before. Eleven consumers apply
  `/50`, and the `CONTRAST.md` note in `:root` already worked this out for the
  light side. The dark side runs the same argument backwards: halving a light
  token on a near-black sheet moves it toward black, so the token has to be
  bright enough to survive. `#a6a6a6` composites to `#858686` on the sheet
  (5.36:1) and `#929292` on popover (4.99:1), and is 8.05:1 at full strength.
  Stock shadcn's `oklch(0.556 0 0)` composites to about 2.2:1, which is a halo.
- The chart ramp runs the other direction. Light mode goes dark to light
  (oklch 0.87 down to 0.269) because the ground is white. On a dark ground it has
  to start from the light end, and every step has to stay above 3:1 on the sheet,
  which is why the darkest step is `#6b6b6b` at 3.68:1 rather than the stock
  `oklch(0.269)`, which is 1.35:1 here and invisible as a data series.

## Text and surfaces, measured

| Pair | Ratio | Bar |
| --- | --- | --- |
| ink `#f3f2f1` on sheet `#0b0c0c` | 17.52:1 | AA, far past |
| muted `#b1b4b6` on sheet | 9.40:1 | AA |
| muted on grey-1 `#1c1c1c` | 8.17:1 | AA |
| muted on popover `#242424` | 7.45:1 | AA |
| ink on card `#1c1c1c` | 15.24:1 | AA |
| `#f4796a` destructive on card | 6.32:1 | AA |
| green `#2f9e6b` as text on sheet | 5.81:1 | AA |
| sheet ink on green fill | 5.81:1 | AA |
| blue `#6ea8dc` on sheet | 7.74:1 | AA |
| red `#f4796a` on sheet | 7.27:1 | AA |
| `#e33f54` hc-red on sheet | 4.76:1 | AA |
| `#01bbff` hc-blue on sheet | 8.91:1 | AA |
| warning wash `#28250b`, ink on it | 13.81:1 | AA |
| success wash `#102019`, ink on it | 15.11:1 | AA |
| alert wash `#291316`, ink on it | 15.66:1 | AA |
| hc-red rule on the alert wash | 4.26:1 | AA, and non-text only |

Worth noting: `--hc-red` **fails** AA for body text on white at 4.11:1, which the
comment above it in `:root` already says. On the dark sheet it passes at
4.76:1. Dark mode is not where that problem lives.

## Borders

`--govuk-grey-2` and `--govuk-border` become `rgb(255 255 255 / 24%)`, which
composites to `#464646` on the sheet (2.08:1) and `#525252` on grey-1 (2.18:1).
A solid grey would have been a fifth neutral competing with the ink, and an alpha
works on every surface it lands on without a token per surface.

That is deliberately stronger than light mode's `#cecece` on white at 1.57:1.
A 1px divider on a dark sheet loses apparent contrast faster than the same
divider on a light one, so matching the ratio is not matching the intent. 2.08:1
is the parity number, not a regression.

The graph paper gets the same treatment: `.landing-grid` and `.hero-grid` draw
their lines with `rgb()` locals that were black at 7%, which is invisible on
`#0b0c0c`. Dark mode swaps in white at 9%, which is 1.23:1 against the sheet,
against 1.17:1 for the black line on cream.

## Focus: the part that had to be got right

There is already a long comment in this file about yellow not being able to
carry focus on a light ground (1.35:1 on white) and the GOV.UK fix being a
black edge alongside it. That reasoning has to hold in both directions.

**The yellow outline does not move and does not need to.** `#ffdd00` is 14.55:1
on the sheet and 12.66:1 on grey-1. It is the one accent that clears 3:1 on its
own without a companion, which is precisely why GOV.UK picked it.

**The black edge moves, automatically.** `--govuk-black` is the edge token in
all 24 focus-ring and hard-shadow rules, so on the dark sheet those edges become
`#f3f2f1`, which is 17.52:1 against the ground. Same job the black edge does at
18.95:1 on cream. `.gl-btn-primary:focus-visible` is
`outline: 3px solid var(--govuk-focus)` plus `box-shadow: 0 0 0 2px
var(--govuk-black)`, so on a dark sheet it is a yellow outline with a light
outer edge: yellow 14.10:1 on the gl-modal's `#101014`, light edge 16.98:1. No
override, no regression, and the comment at that rule already explains the pair.

**The one genuine hazard is ink on a fill that did not move.** Nine rules set
text on the yellow focus fill, and yellow does not change, so the ink on it
cannot follow the theme. `--govuk-accent-ink` is the new token for exactly this:
it stays `#0b0c0c` in both themes, and it replaces `var(--govuk-black)` as the
`color` in `::selection`, `.start-now:focus-visible`,
`.start-now--on-dark` and its hover and focus states,
`.govuk-button:focus-visible`, `.govuk-button--secondary:focus-visible`,
`.govuk-warning-text__icon`, `.start-now.start-now--green:focus-visible` (which
exists twice in this file) and `.btn-game`.

Without it, the focused GOV.UK button would be `#f3f2f1` on `#ffdd00` at
**1.15:1**. Borders and box-shadows on those same states deliberately keep
`var(--govuk-black)` and do flip: a black keyline on the light sheet, a light
keyline where the dark sheet needs to see the button's own edge.

`.btn-game` had `color: #fff` hardcoded on `--govuk-green`, which would have
been 2.7:1 against the lightened green. It now uses the same token.

## Printed artefacts stay printed

**Decision: the boarding pass does not invert. It stays cream, with dark ink,
in both themes.** A boarding pass is a physical artefact. Inverting it would
mean printing white ink on cream paper, which is not what a boarding pass looks
like at any brightness. What dark mode actually does to it is put a dark sheet
behind it, which is exactly what a photograph of a paper ticket looks like on a
dark table.

The same rule covers the rest of the paper family, and applying it is not a
judgement call per component, it is one declaration:

| Scope | What it is |
| --- | --- |
| `.boarding-pass` | the ticket, in `app/(site)/me/boarding-pass.css` |
| `.jrnl-sheet` | the journal composer page |
| `.gl-modal--journal` | the journal dialog, "the paper sheet IS the popup" |
| `.gl-modal--ticket` | the project receipt, "the receipt's own ink-on-paper treatment" |
| `.pix-artifact` | the polaroid mat |

Ink is inherited through custom properties, so re-declaring four of them on
those subtrees restores the whole light palette inside and nothing below has to
know dark mode exists:

```css
.dark :is(.boarding-pass, .jrnl-sheet, ...) {
  --govuk-white: #ffffff;
  --govuk-black: #0b0c0c;
  --govuk-grey-2: #cecece;
  --govuk-grey-4: #484949;
}
```

That is four lines instead of about forty edits, and it does something a
one-off override could not: it fixes `app/(site)/me/boarding-pass.css` **without
touching that file**. Its focus rule at `boarding-pass.css:363` is
`outline: 3px solid var(--govuk-focus)` plus `box-shadow: 0 2px 0
var(--govuk-black)`, and yellow on `#e8dfcc` is 1.02:1, so the black edge is the
entire indicator at 14.79:1. Without the scope that edge would become `#f3f2f1`
on the ticket paper at **1.18:1**, which is a straight regression of a fix this
file already made deliberately. The ticket's own `--ticket-*` locals were already
theme-independent and are untouched.

Three consequences, stated so nobody reads them as oversights:

- The journal dialog and the project receipt stay paper when the theme flips.
  They do not pick up the pixel sheet's dark chrome.
- `--govuk-grey-4` goes back to `#484949` inside them, because a muted label on
  cream is printed ink, not sheet-relative muted text: 8.74:1 on the journal
  cream, against 1.08:1 if it were left at `#f3f2f1`.
- The receipt keeps its white ground, so the `bg-govuk-white` inside it stays
  white and its ink is 19.59:1.

The `/me` skin more broadly needed no token work at all, and it is worth saying
why, because it looks like an omission: it is already a dark system. It is
"cream paper above / black terminal below", with `.gl-modal` at `#101014`,
`.gl-input` at `#17171b` and light ink at 0.92 alpha, in **both** themes.
Dark mode changes its ground, not its chrome.

## Deliberately not inverted

**`--color-pix-*`, all six.** `--color-pix-ink` (`#fffbf1`) is doing two jobs at
once: it is the light ink on the black terminal *and* the cream stock of the
paper artefacts above. Inverting it would break the terminal. `--color-pix-purple`
is `#006b3f`, GOV.UK green, and every place it appears is either the dark
terminal (6.61:1 under white ink) or cream paper (7.4:1), both of which are
correct as-is. `--color-pix-line` at `rgba(0,0,0,0.07)` is a black hairline for
cream and has no dark-mode consumer; `pix-blue`, `pix-lilac` and `pix-yellow`
are all bright enough on a black terminal already. None of them needed
inverting, which is a decision, not an oversight.

**`--hc-red` and `--hc-blue`.** Decorative rules and fills that already clear 3:1
on the dark sheet (4.76:1 and 8.91:1), and `--hc-blue` has no consumer at all.

**The console status pairs** (`--color-status-{neutral,info,success,warning,danger}-{fg,bg,border,dot}`).
These are the one thing here that is *incomplete* rather than settled, so it is
worth being precise. They travel together as an fg-on-bg pair at 4.5:1 or
better, so on a dark sheet they stay legible; they just read as bright chips
rather than dark ones. Inverting them properly means converting that whole
`@theme inline` block to var-backed values (they are literals today, so a
runtime `.dark` override cannot reach them at all) and then budgeting contrast
for five statuses times four tokens. That is a separate change with its own
review, and a half-inverted status pill set is worse than a light one. Filed
here rather than left to look deliberate.

**`--color-bg`.** `.photo-collage__section-label` reads it and nothing defines
it. Pre-existing, unrelated, not mine to fix in this pass.

## Landing stays light

`/` never goes dark, whatever the stored preference or OS setting says.
`LandingLightTheme` (`app/(site)/landing/`) strips the `dark` class while
the route is mounted and restores the stored theme on unmount, and the
footer skips its `ThemeToggle` on `/` so nothing fights it. Dark-mode work
continues everywhere else.

## Tokens I could not sensibly invert, named

1. **The console status pairs**, above. Reachable only by restructuring the
   theme block.
2. **`--color-pix-ink`**, because it is simultaneously terminal ink and paper
   stock. Splitting it means touching the pixel skin's 30-odd usages.
3. **`--color-pix-line`**, because the dark-mode consumer it would need does not
   exist; the graph paper that would use it is governed by its own locals
   instead.

## Things a browser will still show as wrong

Found while doing this, all in markup and therefore out of scope for the token
half. Each is listed so the audit has them in one place.

1. **Nineteen hardcoded `bg-white` call sites** (project and journal cards, the
   legacy inputs, `/me` layout, the shadcn card footer). A stopgap,
   `.dark :where(.bg-white)`, maps them to `--govuk-grey-1` so nothing is
   unreadable. It sits in `@layer utilities` and uses `:where()` so its
   specificity is one class and any `dark:bg-*` added to the markup later beats
   it outright. The real fix is `bg-govuk-white` in the markup, after which the
   stopgap has nothing to catch and should be deleted.
2. **`bg-white` plus `border-govuk-black` inputs** (recipient steps, `FilterBar`).
   The border follows the theme to `#f3f2f1`, so on the grey plate from the
   stopgap above it is a light edge on a mid surface and works out, but the pair
   should be `bg-govuk-white` and `border-govuk-grey-2` like everything else.
3. **The header band and the logo.** The black band inverts to a light band,
   which is correct and deliberate, but any white-on-black asset inside it
   (`Header.tsx` is markup) has to be checked by eye rather than by token.
4. **`.me-tabs` hardcoded inks** were fixed here, because they lived in this
   file: the row's `#1d70b8` and `#0b0c0c` became `var(--govuk-blue)` and
   `var(--govuk-black)`, as did the travelling marker and its trail.
5. **`.game-popup`** (line ~1189) and the `.stray-*` / `-fix` placeholder classes
   are hardcoded light surfaces not reachable from a token. `.game-popup` is
   unused; the `-fix` classes are dead. Left alone rather than deleted, since
   neither is a live surface and removing them is not this pass's business.

## Verification

- `bunx tsc --noEmit` exits 0. One caveat, reported honestly: on this machine it
  first reports a single error in `.next/types/validator.ts`, a gitignored file
  generated at 04:23 that still references `app/(site)/logout/page.js`, which no
  longer exists. `.next/dev/types/validator.ts`, which the running dev server
  regenerated at 08:22, has no such reference. The error is stale build output,
  unrelated to this change, and disappears when `.next/types` is moved aside.
  Worth clearing before anyone reads a red `tsc` as a regression.
- `bun run lint` exits 0 with 0 errors and 12 warnings, all of them pre-existing
  in `.tsx` and `.mjs` files. None in `app/globals.css`.
- `postcss` and `lightningcss` both parse the file cleanly. The only
  lightningcss warnings are the eight Tailwind at-rules it does not know
  (`@custom-variant`, two `@theme`, five `@apply`), which are expected.
- The compiled Tailwind output was read back from the running dev server to
  confirm `.dark`, the paper scope, the `@layer utilities` stopgap and every
  token above actually reach the browser.