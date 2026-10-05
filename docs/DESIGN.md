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

Measured contrast for the pairs above, so nobody has to re-derive them:

| Pair | Ratio | |
| --- | --- | --- |
| black on white | 19.59 | AA, comfortably |
| blue on white | 5.17 | AA |
| green on white | 6.61 | AA |
| grey-4 on white | 8.10 | AA |
| white on green | 6.40 | AA |
| white on blue | 5.13 | AA |
| yellow on white | 1.35 | **Never use.** Focus only, and only with the black edge |

## The legacy token trap

Several tokens predate this file and are named after colours they no longer are.
They still resolve, so nothing breaks, but the names lie and that is how the
next person reintroduces the drift:

| Legacy token | Resolves to | Note |
| --- | --- | --- |
| `--color-pix-purple` | `--govuk-green` | The name is wrong. It has been green since it was introduced |
| `--color-pix-ink` | `--govuk-black` | Was cream |
| `--color-pix-void` | `--govuk-black` | |
| `--color-pix-yellow` | `--govuk-yellow` | |
| `--color-pix-blue` | `--govuk-blue` | Unused |
| `--color-pix-magenta` | `--govuk-blue` | No GOV.UK equivalent. Never passable as text on white (3.43:1) |
| `--color-pix-lilac` | `--govuk-grey-1` | Unusable as text on white at 1.61:1 |
| `--color-pix-line` | `--govuk-border` | |

If you touch a file that uses these, rename the usage to the `--govuk-*` token
while you are there. Do not add new usages.

The `--rw-*` tokens in `app/(site)/landing/rework.css` are the same problem in a
different file: `--rw-navy #12133A`, `--rw-paper #FFFDF5`, `--rw-gray #E0E1E8`,
`--rw-yellow #FFD21F`, `--rw-red #D92B45`, `--rw-muted #55587A`. They resolve
onto the GOV.UK set as they are retired.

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

## Things that are not part of the product

`app/(site)/landing/rework.css` and `app/(site)/me/skin/` hold an elaborate
pixel-art treatment. The git history shows it was deliberately reverted once
already (commit `bed16fe`, "Revert landing to simple GOV.UK page"). It is being
retired rather than repaired. Do not invest in polishing it, and do not add to
it.

## Before you commit

- `bunx tsc --noEmit`
- `bun run lint`
- `bun test --timeout 20000`
- `bun run build`

Once, at the end. Not per edit.
