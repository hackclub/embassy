# Design

One look for the whole product. GOV.UK, white, minimal. This file is the
contract; if a screen needs a colour that is not here, that is the finding to
report, not a new hex to invent.

## The rule

There is one palette. It lives in `app/globals.css` under the `--govuk-*` names.
Every surface, every piece of text and every border comes from it.

The reason is not taste. R12 in `CONTEXT.md` records that this program has
already been publicly criticised for looking generated, and a second palette is
how that happens. Two palettes in one product reads as two products stapled
together, which is exactly what the site looks like today.

## Tokens

Everything already in the codebase resolves to one of these.

| Token | Value | Use |
| --- | --- | --- |
| `--govuk-black` | `#0b0c0c` | Body text, headings, the text inside a yellow focus ring |
| `--govuk-white` | `#ffffff` | Page background, text on a dark or coloured fill |
| `--govuk-blue` | `#1d70b8` | Links, primary actions, focus accents |
| `--govuk-blue-hover` | `#0f385c` | Hover on a blue fill |
| `--govuk-green` | `#006b3f` | Success, and the accent this brand uses in place of a second hue |
| `--govuk-green-dark` | `#004e2d` | Hover on a green fill |
| `--govuk-red` | `#d4351c` | Errors and destructive actions |
| `--govuk-yellow` | `#ffdd00` | Focus ring fill, warning highlight. Never text on white: 1.35:1 |
| `--govuk-grey-1` | `#f3f2f1` | Panel fills, footer, anything that needs to sit back |
| `--govuk-grey-2` | `#cecece` | Borders |
| `--govuk-grey-4` | `#484949` | Secondary text, never body copy |
| `--govuk-focus` | `#ffdd00` | The focus ring fill. Always paired with a black edge |

Measured contrast for the pairs above, so nobody has to re-derive them. Every
figure here was computed with the WCAG relative-luminance formula. Contrast is
symmetric, so "A on B" and "B on A" are the same number. The first version of
this table got two wrong by writing the reverse direction as if it were a
different pair, and an audit caught it.

| Pair | Ratio | |
| --- | --- | --- |
| black on white | 19.59 | AA |
| black on grey-1 | 17.52 | AA |
| grey-4 on white | 9.03 | AA |
| grey-4 on grey-1 | 8.08 | AA |
| green on white | 6.61 | AA |
| white on green | 6.61 | AA |
| blue on white | 5.17 | AA |
| white on blue | 5.17 | AA |
| blue on grey-1 | 4.62 | AA, and the tightest link colour in the product |
| yellow on white | 1.35 | **Never use as text.** Focus ring fill only, always with the black edge |
| grey-2 on white | 1.57 | Border only. Never text, never a fill behind text |

Values that look alarming and are not:

- `grey-2` at 1.57 is a border colour. SC 1.4.11 asks for 3:1 on the boundary of a
  UI component, but a decorative divider between two blocks of text is not a
  component boundary and is exempt. Do not darken `--govuk-grey-2` to chase 3:1:
  it draws every divider in the product and doing that would visibly change the
  design.
- `--color-pix-magenta` at 3.43 clears the large-text bar and fails body text. Not
  usable for prose.
- `--hc-red` at 4.11 clears large text and misses body text, so all 30
  `text-hc-red` uses fail SC 1.4.3 as body copy.
- `--hc-blue` at 2.20 fails everything, including white text sitting on it.

The full audit, with every measured pair and thirteen proposed diffs, is in
`docs/CONTRAST.md`.

## The legacy token trap

Several tokens predate this file and are named after colours they no longer are.
The mappings below are the intent. **Several have not been applied yet**, and the
"actual" column is what is in the file right now. Treat the intent column as the
target and the actual column as the work still to do.

| Legacy token | Intent | Actual today | Note |
| --- | --- | --- | --- |
| `--color-pix-purple` | `--govuk-green` | `#006b3f` | Already green. The name is wrong and always has been |
| `--color-pix-ink` | split in two | `#fffbf1`, cream | **Not changed.** An earlier version of this file claimed it was already black. It was not |
| `--color-pix-void` | `--govuk-black` | `#000000` | Equivalent in effect |
| `--color-pix-yellow` | `--govuk-yellow` | `#ffee00` | Close enough, but not the token |
| `--color-pix-blue` | `--govuk-blue` | `#0084ff` | Unused |
| `--color-pix-magenta` | `--govuk-blue` | `#ff00cc` | 3.43 on white. Large text at best |
| `--color-pix-lilac` | `--govuk-grey-1` | `#efb9ff` | 1.61 on white. Unusable as text |
| `--color-pix-line` | `--govuk-border` | `rgba(0,0,0,0.07)` | Unused |

`--color-pix-ink` cannot simply be remapped, and that is the interesting one. It
is used as a text colour for the dark half of the theme, where it sits on
`--color-pix-void` and measures 20.32, and as a paper colour for the cream half.
Those two uses are mutually exclusive on a single element, and
`app/(site)/me/JournalEntryRow.tsx` puts `bg-pix-ink` and `text-pix-ink` on the
same anchor, which measures **1.00:1**. A timelapse title is rendering as nothing.

Splitting it into a text token and a surface token is the fix. Renaming is
optional; splitting is not.

If you touch a file that uses these, move the usage to the `--govuk-*` token while
you are there. Do not add new usages of a legacy name.

The `--rw-*` tokens in `app/(site)/landing/rework.css` were the same problem in a
different file. That file has been rewritten; the footer's `.ft-*` rules are the
only live part left in it.

## Body, footer and the seam

The page background is `--govuk-white`. Body text is `--govuk-black`, which is
19.59:1.

The footer is `--govuk-grey-1`, and the boundary between the two was measured at
**1.30:1**, which is invisible. That is a real defect: a maker cannot tell where
the content ends. Fix it with a `--govuk-grey-2` top border on the footer at
minimum, and check the result at 1px and at 2px. Do not fix it by darkening the
footer, which trades a seam problem for a contrast problem.

## Focus

Every interactive element gets the same pair:

```css
outline: 3px solid var(--govuk-focus);
outline-offset: 0;
box-shadow: 0 2px 0 var(--govuk-black);
```

Yellow on white is 1.35:1, so the yellow is never the indicator on its own. The
black edge carries it, which is why the pair is restated rather than inherited in
any file that imports CSS outside `@layer base`.

Touch targets are 44 by 44. A visible control may be smaller inside that target,
never the target itself.

## Typography

GOV.UK's scale, no more. Body 1rem with a line height around 1.5 to 1.6. Headings
step down through a small fixed set. Nothing is set in a decorative face for
body copy.

The pixel and display faces stay where they are for `/me` headings only. They
are the one place the brand is allowed to be loud, and they carry no body text.

## Components

Use what is in `components/ui`. That is shadcn, it is already configured, and
each of those components already has the focus behaviour, the keyboard handling
and the ARIA that a hand-rolled one will not have.

Do not hand-roll a badge, a dialog, a dropdown, a sheet, a popover, a tooltip or a
table. `components/ui` already has `badge`, `dialog`, `sheet`, `dropdown-menu`,
`popover`, `tooltip`, `card`, `table`, `tabs`, `select`, `input`, `textarea`,
`label`, `separator`, `avatar`, `skeleton` and `input-group`. If something is
genuinely missing, add it with `bunx shadcn@latest add <name>` rather than
writing it.

Where a component must be restyled to GOV.UK colours, restyle the variant in
`components/ui`, not every call site.

## The project card is a paper ticket, and that is deliberate

The owner asked for the boarding-pass card back after `1cf2775` replaced it with a
flat GOV.UK card. It is not a stylistic leftover. A project is a thing a maker
built and handed in, and the ticket is the metaphor for that: cream stock, a
perforated stub down the right edge, a dashed seam you drag to cut, a barcode.
`boarding-pass.css` is the stylesheet and it defines its own five values
(`--ticket-paper`, `--ticket-text`, `--ticket-muted`, `--ticket-alert`,
`--ticket-accent`). Keep them local to that file. Do not fold them into the
GOV.UK palette, and do not reintroduce `--color-pix-*` for the card: those
tokens were remapped onto GOV.UK greens in `b2955b9`, so the names no longer mean
what they say.

Restoring the look did not mean restoring its bugs. Three things from the old
version were defects and stayed fixed:

- The stub seam was `rgba(36, 26, 14, 0.4)` over cream, which is 2.38:1. It is
  0.55 now, 3.53:1, so the dashed line is a perceivable boundary (SC 1.4.11).
- Card hairlines were `0.15` alpha over cream, 1.34:1. They are `0.3` now. Still
  decorative, still subtle, but visible on a laptop screen in daylight.
- The old card put `text-pix-ink` (near-white) on the cream stock in several
  places, once at 1.00:1. Those are `--ticket-text` now.

Everything inside a dialog is a different question. The journal sheet and the
build-log views sit on `--color-pix-ink`, not on ticket stock, so they stay on
GOV.UK colours. The `modern ? ... : ...` branches in `ProjectCard.tsx` that
still carry ticket styling are dead: `modern` is `dialog !== null`, and every one
of them is inside a dialog.

## Things that are not part of the product

`app/(site)/landing/rework.css` holds a pixel-art treatment. The git history shows
it was deliberately reverted once already (commit `bed16fe`, "Revert landing to
simple GOV.UK page"). It is being retired rather than repaired. Do not invest in
polishing it, and do not add to it.

`app/(site)/me/skin/PixelButton.tsx` was deleted in `1cf2775` and stays deleted.
Every caller is on the shadcn `Button` now, which is the rule above. The card's
ticket look does not need it back.

## The square Card

`Card` takes a `variant`. `"default"` is what it always was. `"square"` is the
GOV.UK treatment the maker shop cards were hand-assembling at the call site,
override class by override class:

- square corners, so no `rounded-xl`
- a `--govuk-grey-2` hairline instead of the default 10% foreground ring
- a 12px gap between the card's blocks, not 16px
- a footer on white with a grey-2 divider and no bottom rounding

Write `<Card variant="square">`, not the classes. That is the rule in the
Components section above, and the shop page was breaking it on every item.

The footer rules hang off `group/card` rather than taking a `variant` prop of
their own, so `<CardFooter>` at the call site stays empty.

The token is `--govuk-grey-2`, not `--govuk-border`. Both are `#cecece` in
`app/globals.css`, so nothing moves visually either way, but `govuk-grey-2` is
the name the GOV.UK Design System uses and the one the maker side already uses
everywhere. `app/(admin)/**` picked up `govuk-border`, which reads as a role
rather than a colour and duplicates the value. Fold those uses onto
`--govuk-grey-2` the next time you are in those files.

Two things stayed at the call site.

`py-0` is not in the variant. It is there because the card opens with a full
bleed image wrapper, which is a fact about a shop item rather than about the
variant. A future square card that is not full bleed would silently lose its
vertical padding if the variant carried it.

The item cards do not use `size="sm"`, even though it resolves the gap to the
same 12px. `size="sm"` also drops `--card-spacing` to 12px and both CardContent
and CardFooter read it, so the text inset and the footer padding would have gone
from 16px to 12px with it. The variant sets the gap on its own and leaves the
inset alone.

**The empty state changed shape.** It rendered with rounded corners and the
default 10% ring while the item cards under it were square, so one page had two
shapes. It takes `variant="square"` now and matches. If the owner wants the
rounded version back, that is one word on the empty state Card and nothing else.

The `border-b border-govuk-grey-2` on the image wrapper stayed where it was. It
divides the image from the text inside the card, so it is a divider between two
pieces of content, not a restyle of the card's edge.

Still open on the admin side: `ShopAdminClient.tsx` puts
`border-govuk-border border-dashed` on a default Card for its add item panel,
so that panel is rounded while the maker's shop cards are square. Someone who
owns that file should decide whether it wants the variant.

## Before you commit

- `bunx tsc --noEmit`
- `bun run lint`
- `bun test --timeout 20000`
- `bun run build`

Once, at the end. Not per edit.
