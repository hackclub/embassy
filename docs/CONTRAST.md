# Contrast

Every ratio below was computed with WCAG 2.x relative luminance and rounded to two decimals. Body text needs 4.5:1 (SC 1.4.3). Large text (24px, or 18.66px bold and up), component boundaries, icons and focus indicators need 3:1 (SC 1.4.11, SC 2.4.11). Disabled and placeholder text have no minimum. For large text 3:1 replaces 4.5:1.

## DESIGN.md corrections

Six of its eight figures reproduce. Two do not, and the footer measures the wrong grey. Contrast is symmetric, so white on a colour must equal that colour on white.

| Pair | Doc said | Measured |
| --- | --- | --- |
| black on white | 19.59 | 19.59 confirmed |
| blue `#1d70b8` on white | 5.17 | 5.17 confirmed |
| green `#006b3f` on white | 6.61 | 6.61 confirmed |
| white on green | 6.40 | 6.61 |
| white on blue | 5.13 | 5.17 |
| grey-4 `#484949` on white | 8.10 | 9.03, no grey on white measures 8.10 |
| focus yellow on white | 1.35 | 1.35 confirmed |
| footer `--govuk-grey-1 #f3f2f1` vs white | 1.30 | 1.12, and the footer is not that grey |

The footer renders `.ft` with `background: var(--rw-gray)` = `#E0E1E8` (`app/(site)/layout.tsx:7`, `Footer.tsx`, `rework.css`). The real seam is `#E0E1E8` vs white at 1.30. The doc's proposed `--govuk-grey-2 #cecece` border on `#E0E1E8` is 1.21:1, worse than the fill. Navy `--rw-navy #12133A` is 13.65:1 on `#E0E1E8` and 17.80:1 on white.

## Failures

| # | Location | Pair | Ratio | Needs |
| --- | --- | --- | --- | --- |
| 1 | `app/(site)/me/JournalEntryRow.tsx:159,175` | `text-pix-ink #fffbf1` on `bg-pix-ink #fffbf1` | 1.00 | 4.5 fails, invisible title. Same element: `border-pix-ink/20` 1.00, `text-pix-lilac #efb9ff` 1.56. Fix: title to `text-pix-void` (20.32), caption to `--govuk-blue` (5.00) |
| 2 | 11 places, light surfaces | `--color-pix-magenta #ff00cc` as text | 3.43 on `#ffffff`, 3.32 on `#fffbf1`, 2.59 on `#e8dfcc`, 2.92 on `#ffe6fa`, 2.83 on `#ffe2ed`; passes 6.12 on `#000000`, 5.37 on `#161318` | 4.5 fails on light. Sites: `ImageUpload.tsx:73` glyph on magenta fill 3.43, `:104` text on white 3.43, `InlineImageButton.tsx:58`, `JournalEntryEditForm.tsx:151,171`, `ProjectForm.tsx:349`, `JournalEntryRow.tsx`, `boarding-pass.css:313` stub caption 2.59. Fix: `#a12622` (7.46 white, 7.22 cream, 5.63 paper) |
| 3 | `RecipientProgressTracker.tsx:34,45` | `--hc-blue #01bbff` text on white, fill vs white, white text on fill | 2.20 all three | 4.5 and 3:1 fail. Fix: `--govuk-black` on fill 8.91, `--govuk-blue` on white 5.17 |
| 4 | `globals.css:284,562,569,580,599,647,704` plus 30 `text-hc-red` TSX uses | `--hc-red #e33f54` | 4.11 on `#ffffff`, 3.78 on `#fdf3f4`, 4.11/4.06 on white/`#fcecee`; borders at 4.11 pass 3:1 | 4.5 fails as text. Fix: `--govuk-red #d4351c` (4.86 white, 4.46 `#fdf3f4`) |
| 5 | `globals.css`, `app/(site)/logout/page.tsx:20`, `RecipientLayout.tsx:20` | `--govuk-grey-2 #cecece` on white 1.57, `--border #e5e5e5` on white 1.26, on `--muted #f5f5f5` 1.15, grey-2 on `--govuk-grey-1` 1.41 | 1.15 to 1.57 | 3:1 fail as boundaries. `#767676` passes (4.54 white, 4.16 muted). `logout/page.tsx:20` uses grey-2 as text at 1.57, fix to grey-4 (9.03). `RecipientLayout.tsx:20` sits on black at 14.12, fine |
| 6 | `globals.css:3330,3384`, `DataTable.tsx:60` | yellow focus alone | 1.30 on `#fffbf1`, 1.35 on white | 3:1 fail. `.jrnl-body:focus-visible` (`globals.css:3147`) with black edge is 18.95. Fix: add `box-shadow: 0 0 0 2px var(--govuk-black)`. `BuyItemForm.tsx:94` yellow on disabled grey 1.20 is unreachable (disabled select). `.start-now` orphan yellow fill with black text 14.55 passes |
| 7 | `globals.css:357` `.start-now--green:focus-visible` | `#0b0c0c` on `#006b3f`, 2px edge on green | 2.96 | fails both. Orphan class, no TSX use. Fix: yellow fill with black text 14.55, or white on green 6.61 |
| 8 | `globals.css:85` | `--sidebar-ring #a1a1a1` on `--sidebar #fafafa` | 2.48 | 3:1 fail. `--ring` is 16.58. One-line fix |
| 9 | console muted panel | `--muted-foreground #737373` | 4.34 on `--muted #f5f5f5`, 4.73 on `--card`, 4.53 on `--sidebar` | 4.5 fails on muted only. Fix: `--govuk-grey-4 #484949` (8.28 on panel) |
| 10 | `StatusBadge.tsx`, `console/status-badge.tsx` | `--status-*-border` on fill, bg on white card | borders 1.32 to 1.40, fills 1.09 to 1.15; fg on bg 7.03 to 9.56 pass; dots 3.42 to 5.05 (warning dot 3.42 fails) | border fails 3:1. Two badge implementations live; stock-palette fg on bg 6.86 to 9.50, borders 1.1 to 1.2. Consolidate on token version, fix border token |
| 11 | footer `.ft` | seam 1.30, proposed grey-2 border 1.21, navy 13.65/17.80; `.ft:hover` yellow underline 1.11; `.ft :focus-visible` yellow 1.11 with navy `box-shadow` 13.65 | see ratios | seam and hover fail. Footer text fine: navy 13.65, `--rw-muted` 5.26. Fix: navy top border, navy underline |
| 12 | `boarding-pass.css`, ticket paper `#e8dfcc` | `#6b5d4a` 4.82 pass, `#241a0e` 12.90 pass, spines 4.82 to 5.63 pass, purple focus 4.99 pass, awaiting 4.99 pass; barcode rule `rgba(36,26,14,0.15)` 1.34 fail, links rule 1.34 fail, seam `rgba(36,26,14,0.4)` dashed 2.37 fail, magenta caption 2.59 fail | see ratios | rules fail 3:1. Dialog spines sit on `#fffbf1` not paper (`MessageEnvelope.tsx:224`, `TicketDialog.tsx:88`): 6.18 default, 7.22 alert, 6.40 attention, all pass |
| 13 | journal sheet `#fffbf1` | `#241a0e` at alpha: 0.35 2.18 (`.gl-input::placeholder`), 0.40 2.48 (`.jrnl-body::placeholder`, `.jrnl-empty`), 0.45 2.85 (`.jrnl-tools-note`, `.jrnl-count`), 0.55 3.82 (`.gl-close`, `.gl-hint`), 0.60 4.46 (`.jrnl-lapse-meta`), 0.70 6.22 pass | see ratios | placeholders have no minimum. Other four fail 4.5. Fix: `--govuk-grey-4` (6.38 on sheet) |
| 14 | `message-envelope.css:41`, `MessageEnvelope.tsx:213` | count `#fffbf1` on `#006b3f` 6.40 pass, on `#a12622` 7.22 pass, fills vs white 6.61/7.46 pass; white ring vs white page 1.00 fail | see ratios | ring fails but fill carries it. Not worth fixing. Count glyph is `aria-hidden`, name comes from button `aria-label` |
| 15 | spines, both grounds | default `#6b5d4a` 6.18/4.82, alert `#a12622` 7.22/5.63, attention `#006b3f` 6.40/4.99 on `#fffbf1`/`#e8dfcc` | all pass | no failure, recorded for completeness |
| 16 | dark alphas `rgba(255,251,241,a)` | 0.40: 3.57/3.74/3.74; 0.50: 5.14/5.17/5.19; 0.70: 9.66/9.06/9.23; 0.78: 12.03/11.04/11.29 on `#000000`/`#161318`/`#101014` | pass for real text | pattern to copy |
| 17 | `rework.css` (`layout.tsx:7`, 800 lines, `.rw-*` dead, `.ft-*` live via `Footer.tsx`) | `--rw-muted #55587A` on paper 6.73 pass, on white 6.86 pass, on navy 2.60 fail, on grey 5.26 pass; `--rw-red #D92B45` on paper 4.71 pass, on navy 3.71 fail, on yellow 3.31 fail; yellow outline on paper 1.42 fail; `#E0E1E8` vs white 1.30 | see ratios | dead palette plus live footer failures. Retire the file |

## Palette

| Tokens | Values | Ratio / status |
| --- | --- | --- |
| `--govuk-focus` vs `--govuk-yellow` | both `#ffdd00` | same colour, harmless |
| `--color-pix-purple` vs `--govuk-green` | both `#006b3f` | same colour. `globals.css:236`. Port replaced site2026 `#7d3bff` with a name that was already green. 11 TSX uses, ~30 CSS refs. Real purple `#7d3bff` would be 5.33 white, 3.46 pix-card, 4.02 paper |
| `--govuk-yellow #ffdd00` vs `--color-pix-yellow #ffee00` | 1.12 apart | one token. Both fail alone on cream (1.30/1.16) without black edge |
| `--govuk-grey-1 #f3f2f1` vs `--color-pix-ink #fffbf1` | 1.08 apart | two near-white fills, invisible side by side |
| `--govuk-black #0b0c0c` vs `--color-pix-void #000000` | 1.07 apart | keep both or drop one |
| `--govuk-grey-2 #cecece` vs `--color-pix-lilac #efb9ff` | 1.02 apart | grey border vs lilac text unreadable together |
| `--hc-red #e33f54` vs `--govuk-red #d4351c` | 1.18 apart | neither reliably passes 4.5 as text, govuk-red closer |
| `--color-pix-blue #0084ff` | 3.66 on white | unused, large-text only |
| `--color-pix-line rgba(0,0,0,0.07)` | unused | no utility, no `var()` |
| `--govuk-red-dark #942514`, `--govuk-green-dark #004e2d` | dark steps | no `--color-*` utility; green-dark used via `var()` in CSS |
| `--color-pix-lilac #efb9ff` | 1.61 on white | 4 dark-half uses only |
| `--destructive #e7000b` | no foreground token; `text-primary-foreground #fafafa` 4.56, `#ffffff` 4.76, `#0b0c0c` 4.11, `--govuk-red` 1.02 | use `#ffffff` (4.76) |
| `--muted-foreground #737373` | 4.34 on muted, rest of shadcn set fine (`--foreground` 18.15, `--secondary/accent-foreground` 16.42, `--ring` 15.87) | only failing console token |
| discord skin | `#ffffff` on `#5865f2` 4.61 pass thin, `#949ba4` on `#313338` 4.50 at the line | re-measure after any colour change |

`--color-pix-ink` is `#fffbf1` (`globals.css:234`), still cream, not `--govuk-black`. As text on void 20.32 and pix-card 17.82 it works. On white 1.03 and on itself 1.00 it fails. The name reads dark and the value is light. Fixes move dark-half text to `--color-pix-void`.

## Surfaces

| Surface | Value | On it | Verdict |
| --- | --- | --- | --- |
| page `globals.css:260` | `#ffffff` | body copy, links, tables, forms | clean |
| footer `.ft` `rework.css:738` | `#E0E1E8` | navy 13.65, muted 5.26 | text fine, seam 1.30, hover 1.11 |
| sidebar `--sidebar` | `#fafafa` | foreground 18.96, muted 4.53 | ring 2.48 |
| card `--card`, popover | `#ffffff` | foreground 19.79, muted 4.73 | border 1.26 |
| muted/secondary/accent | `#f5f5f5` | hover rows, badge fills | muted 4.34, border 1.15 |
| primary fill `--primary` | `#171717` | `#fafafa` 17.16 | fine |
| destructive | `#e7000b` | `#fafafa` 4.56 | no foreground token |
| ticket `#e8dfcc` `boarding-pass.css:2` | paper | `#241a0e` 12.90, `#6b5d4a` 4.82, spines to 5.63 | magenta 2.59, rules 1.34 |
| receipt sheet `.gl-modal--ticket` `globals.css:1693` | `#fffbf1` | `#241a0e` 16.53, `#6b5d4a` 6.18, `#a12622` 7.22 | focus `#241a0e` 16.53 fine |
| journal sheet `globals.css:3012` | `#fffbf1` | `#241a0e` 16.53, `#2b2114` 15.27 | ink alphas 0.35 to 0.55 fail |
| pix-card `globals.css:1458` | `#161318` | ink 17.82, yellow 15.33, lilac 11.45, magenta 5.37 | border 1.84 |
| pix-btn `globals.css:1226`, pix-field `:1517`, pix-popup `:1545` | `#000000`/`#0b0b0b` | ink 19.05 to 20.32 | field placeholder 3.57, borders 1.32/2.95 |
| gl-input `globals.css:1916` | `#17171b` | ink 15.12 | border 1.32 |
| tabs active `globals.css:2177` | `#ffee00` | void 17.48 | fine |
| collage/discord/game/govuk/notify/code blocks | see full list in git history | mostly pass; dotted game border 2.01 orphan, popup border 2.26 orphan, yellow rule on `#fff3cd` 1.22, collage border 1.26, status fills: fg 7.03 to 9.56 pass, borders 1.32 to 1.40 fail | orphans noted, status borders fail |
| status fills `globals.css:196-219` | 5 near-white tints | fg 7.03 to 9.56 | borders 1.32 to 1.40 |

About thirty distinct backgrounds. Twenty-six sit in `/me`, the ticket card and the two modals.
