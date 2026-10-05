# Contrast

A measured audit of every colour pair in the product. Every number here was
computed, not estimated. `DESIGN.md` has eight figures; six of them reproduce
exactly and two do not. Those two are corrected below, because everything else in
this file is built on them.

Method, so anyone can re-derive a row: WCAG 2.x relative luminance
`(R/12.92 if c <= 0.04045 else ((c+0.055)/1.055)^2.4)`, weighted
`0.2126 R + 0.7152 G + 0.0722 B`, ratio `(L1 + 0.05) / (L2 + 0.05)`. `oklch()`
is converted through Oklab to linear sRGB and then gamma-encoded; out-of-gamut
values are clipped, which is what a browser does. Alpha is composited in
gamma-encoded sRGB, which is what a browser does for `rgb()`/`rgba()` and for
`oklch()` with an alpha. Ratios are rounded to two decimals for reading and the
threshold decisions were taken against the unrounded value.

Thresholds, as given:

| What | Needs |
| --- | --- |
| Body text | 4.5:1 (SC 1.4.3) |
| Text at 24px, or 18.66px bold and up | 3:1 |
| UI component boundary, icon, focus indicator | 3:1 (SC 1.4.11) |
| Focus indicator against the adjacent background | 3:1 (SC 2.4.11) |
| Disabled or placeholder text | no minimum |

A caveat worth stating once: for large text, 3:1 replaces 4.5:1, not stacks with
it. Rows below are judged against 4.5:1 and marked where 3:1 would be enough
because of the type size.

## The eight numbers DESIGN.md already had

| Pair | Doc | Measured | |
| --- | --- | --- | --- |
| black on white | 19.59 | 19.59 | confirmed |
| blue on white | 5.17 | 5.17 | confirmed |
| green on white | 6.61 | 6.61 | confirmed |
| white on green | 6.40 | **6.61** | wrong |
| white on blue | 5.13 | **5.17** | wrong |
| grey-4 on white | 8.10 | **9.03** | wrong |
| focus yellow on white | 1.35 | 1.35 | confirmed |
| footer grey vs white page | 1.30 | **1.12** | wrong, and it measured the wrong grey |

The first two wrong rows are the interesting ones, because contrast is
symmetric. `(L_light + 0.05) / (L_dark + 0.05)` does not care which side you
name. White on `#006b3f` has to be 6.61 if green on white is 6.61, and white on
`#1d70b8` has to be 5.17 if blue on white is 5.17. So 6.40 and 5.13 are
internally inconsistent with the rows directly above them in the same table. They
look like numbers taken from a different pair. Nothing breaks: all three are AA
either way. But they should not be quoted.

`grey-4 on white` at 8.10 does not correspond to `#484949`. No grey on white
measures 8.10, so that figure came from some other colour.

The footer row needs more than a correction. `DESIGN.md` says the footer is
`--govuk-grey-1` and measures that against white. The footer is not
`--govuk-grey-1`. `app/(site)/layout.tsx:7` imports `rework.css`, `Footer.tsx`
renders `<footer className="ft">`, and `.ft` is
`background: var(--rw-gray)` = `#E0E1E8`. So the number that describes what
actually renders is:

| Pair | Ratio |
| --- | --- |
| `--rw-gray #E0E1E8` vs the white page, the real footer seam | **1.30** |
| `--govuk-grey-1 #f3f2f1` vs the white page, what the doc measured | 1.12 |

The conclusion the doc reached is right, the diagnosis underneath it is wrong.
`DESIGN.md` proposes a `--govuk-grey-2` top border to fix the seam. On the
footer that actually renders, `--govuk-grey-2 #cecece` measures **1.21:1**
against `#E0E1E8`, which is worse than the fill it is supposed to separate. The
proposed fix does not work on the real footer. The navy the footer already uses
does: `--rw-navy #12133A` is 13.65:1 on `#E0E1E8` and 17.80:1 against the white
page above it. That is fix 1 in the diffs at the end.

## Failures, most severe first

Severity is by how much content is lost, then by how many places it happens.

### 1. Invisible text. The lapse link on the journal row

`app/(site)/me/JournalEntryRow.tsx:159` and `:175`.

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `text-pix-ink #fffbf1` on `bg-pix-ink #fffbf1` | **1.00** | SC 1.4.3, fails by any reading |

The anchor is `bg-pix-ink` and the title inside it is `text-pix-ink`. Same
colour, same element, so the timelapse title renders as nothing at all. This is
the worst failure in the product because there is no partial reading to fall
back on.

Two more on the same element: `border-pix-ink/20` on the `#fffbf1` fill is
**1.00**, and `text-pix-lilac #efb9ff` on `#fffbf1` is **1.56**.

Fix is one class. `text-pix-ink` to `text-pix-void` takes the title to 20.32:1.
For the caption, `--govuk-blue` reaches 5.00:1 on the same fill.

### 2. `--color-pix-magenta #ff00cc` is used as text on a light background in eleven places

Magenta passes on the dark half of `/me` and fails everywhere else.

| Surface | Ratio | Criterion |
| --- | --- | --- |
| `#ffffff` white page | 3.43 | SC 1.4.3 fails, SC 1.4.6 large-only passes |
| `#fffbf1` journal / ticket sheet | 3.32 | SC 1.4.3 fails |
| `#e8dfcc` ticket paper | 2.59 | fails both, and below 3:1 |
| `#ffe6fa` `bg-pix-magenta/10` on white | 2.92 | fails both |
| `#ffe2ed` `bg-pix-magenta/10` over the sheet | 2.83 | fails both, and it is the border |
| `#000000` void button | 6.12 | passes |
| `#161318` pix-card | 5.37 | passes |

The call sites that fail:

- `app/(site)/me/ImageUpload.tsx:73` `bg-pix-magenta` behind a `text-white` ×
  glyph. 3.43:1 for the glyph, and the fill against the surrounding card is
  irrelevant because the glyph is what carries it.
- `app/(site)/me/ImageUpload.tsx:104` `text-pix-magenta` on the white `/me`
  page. 3.43:1.
- `app/(site)/me/InlineImageButton.tsx:58` error text, and
  `JournalEntryEditForm.tsx:151`, `:171`, `ProjectForm.tsx:349`,
  `JournalEntryRow.tsx`. That is 13 `text-pix-magenta` uses in total across
  `app/(site)/me/`.
- `app/(site)/me/boarding-pass.css:313`
  `.boarding-stub-caption[data-tone="alert"]` on the `#e8dfcc` stub. 2.59:1.

`#a12622` is already the paper red in `boarding-pass.css` and measures 7.46 on
white, 7.22 on the cream sheet and 5.63 on the ticket paper. Swapping magenta for
it fixes every light-surface case. On the dark half magenta stays as it is, or
moves to `--govuk-red #d4351c` if one red is the goal.

### 3. `--hc-blue #01bbff`, at 2.20:1 on white, used as both text and a fill

`app/(site)/recipient/[token]/_components/RecipientProgressTracker.tsx`

| Line | Pair | Ratio | Criterion |
| --- | --- | --- | --- |
| 34 | `text-hc-blue #01bbff` on white | **2.20** | SC 1.4.3 fails |
| 45 | `bg-hc-blue` fill vs white | **2.20** | SC 1.4.11 fails |
| 45 | `text-white` on the `#01bbff` fill | **2.20** | SC 1.4.3 fails |

Line 45 fails three ways at once: the step number is invisible on the current
step, the step marker is invisible on the white page, and the link text at line
34 is invisible too. `--govuk-black` on the `#01bbff` fill is 8.91, and
`--govuk-blue` is 5.17 on white and 5.13 with white text on it.

### 4. `--hc-red #e33f54` is 4.11:1 on white, so every use of it misses 4.5

It clears the 3:1 non-text bar comfortably and fails text everywhere.

| Site | Pair | Ratio | Criterion |
| --- | --- | --- | --- |
| `globals.css:284` `.text-hc` | `#e33f54` on `#ffffff` | **4.11** | SC 1.4.3 fails |
| `globals.css:562,599` | `border: 2px` `#e33f54` on `#fdf3f4` | **3.78** | SC 1.4.11 passes |
| `globals.css:569,580` | title and link text on `#fdf3f4` | **3.78** | SC 1.4.3 fails |
| `globals.css:704` `.hero-accent` | `border-left: 4px` on white | **4.11** | SC 1.4.11 passes |
| `globals.css:647` `.tl-dot` | `outline: 2px` on white | **4.11** | SC 1.4.11 passes |
| 30 `text-hc-red` uses in TSX | on white and on `#fcecee` | **4.11 / 4.06** | SC 1.4.3 fails |

`--govuk-red #d4351c` is 4.86 on white and 4.46 on `#fdf3f4`, and passes as a
border at 4.86 and 4.46. It is the palette's own error colour and it is already
in `:root`. `DESIGN.md` reserves `--hc-*` as the Hack Club brand hue, which is
what makes this a decision rather than a typo: either the errors move to
`--govuk-red`, or `--hc-red` gets a darker step for text and the palette grows a
token. The first is smaller and matches the contract.

### 5. `--govuk-grey-2 #cecece` at 1.57:1 on white, and `--border` at 1.26:1

These are the borders on the page and in the console, and both fail SC 1.4.11.

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `--govuk-grey-2 #cecece` on `#ffffff` | **1.57** | SC 1.4.11 fails |
| `--border oklch(0.922 0 0)` = `#e5e5e5` on `#ffffff` | **1.26** | SC 1.4.11 fails |
| `--border` on `--muted #f5f5f5` | **1.15** | SC 1.4.11 fails |
| `--govuk-grey-2` on `--govuk-grey-1 #f3f2f1` | **1.41** | SC 1.4.11 fails |
| `#767676` on `#ffffff` | 4.54 | passes |
| `#767676` on `--muted #f5f5f5` | 4.16 | passes |

Where the border is the only thing conveying the boundary this is a real defect.
That covers `.govuk-task-list__item`, `.govuk-summary-list__row`,
`.section-rule`, the timeline rail, the table rules in
`.journal-markdown`, and every `border` utility in the console. Where a border is
purely decorative next to a shadow or a fill, 1.57:1 is acceptable and those are
not failures.

One place does use `--govuk-grey-2` as text, which is worse:
`app/(site)/logout/page.tsx:20` `text-govuk-grey-2` on white, **1.57:1**. Also
`RecipientLayout.tsx:20`, but that one sits on `bg-govuk-black`, where `#cecece`
is 14.12:1 and passes.

### 6. Yellow focus with no black edge

`DESIGN.md` says the yellow ring always needs the black edge and gives the pair.
Three rules take the yellow on its own.

| Rule | Background | Ratio | Criterion |
| --- | --- | --- | --- |
| `globals.css:3330` `.jrnl-lapse-card:focus-visible`, `.jrnl-lapse-more` | `#fffbf1` | **1.30** | SC 2.4.11 fails |
| `globals.css:3384` `.jrnl-submit:focus-visible` | `#fffbf1` | **1.30** | SC 2.4.11 fails |
| `app/components/DataTable.tsx:60` `ring-govuk-focus` | `#ffffff` | **1.35** | SC 2.4.11 fails |

`.jrnl-body:focus-visible` at `globals.css:3147` gets this right: yellow outline
plus `box-shadow: 0 0 0 2px var(--govuk-black)`, 18.95:1. The two rules above it
were missed. `DataTable.tsx:60` also sets `focus-visible:outline-none`, so there
is nothing else carrying focus.

Two more yellow pairs that cannot render, so they are noted rather than counted:

- `app/(site)/me/shop/BuyItemForm.tsx:94` `focus-visible:outline-govuk-yellow`
  against `disabled:bg-govuk-grey-1`. 1.20:1. The same class sets
  `disabled:`, and a disabled `<select>` is not focusable, so the pair is
  unreachable. It would fail if the disabled and focus states ever overlapped.
- `globals.css:315` `.start-now:focus-visible`. Yellow fill with black text,
  14.55:1 for the text. Passes. `.start-now` is an orphan class.

### 7. `.start-now--green:focus-visible` puts black text on the green fill

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `#0b0c0c` on `#006b3f` | **2.96** | SC 1.4.3 fails both |
| the 2px `box-shadow` edge on green | **2.96** | SC 2.4.11 fails |

`.start-now:focus-visible` (line 315) sets `background: var(--govuk-focus)`, so
the yellow fill with black text was clearly the intent. The `--green` variant at
line 357 overrides `color` to black and leaves the green fill underneath. Either
drop that one `color` override, so the focus fill turns yellow and the text stays
black at 14.55:1, or drop it and keep white text on green at 6.61:1.

`.start-now` and `.start-now--green` are both orphans: no TSX file uses either.
`StartNowButton.tsx` uses `.govuk-button`. So this is dead code that will fail
the moment someone reaches for the class name.

### 8. `--sidebar-ring` was left at the old grey

`globals.css:85` is `--sidebar-ring: oklch(0.708 0 0)` = `#a1a1a1`, the value the
comment at lines 58 to 70 says was replaced everywhere else.

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `--sidebar-ring #a1a1a1` on `--sidebar #fafafa` | **2.48** | SC 2.4.11 fails |
| `--ring oklch(0.22 0 0)` on the same | 16.58 | passes |

One line in `:root`.

### 9. `--muted-foreground` at 4.34:1 on the muted panel

| Surface | Ratio | Criterion |
| --- | --- | --- |
| `--muted #f5f5f5` | **4.34** | SC 1.4.3 fails |
| `--card #ffffff` | 4.73 | passes |
| `--sidebar #fafafa` | 4.53 | passes, barely |

`--muted-foreground: oklch(0.556 0 0)` is `#737373`. It passes on white and on
the sidebar and misses on `--muted`, which is also `--secondary` and `--accent`,
so every shadcn hover, selected row and badge background in the console. 17
`text-govuk-text-muted` uses in TSX sit on white and are fine. `--govuk-grey-4`
at `#484949` is 8.28 on the same panel and would be the one-line fix.

### 10. `--status-*-border` and `--status-*-bg` never reach 3:1

The `fg` on `bg` pairs are all comfortable, which is what the comment at
`globals.css:193` promises.

| Status | fg on bg | dot on bg | border on bg | bg on the white card |
| --- | --- | --- | --- | --- |
| neutral | 9.56 | 5.05 | **1.32** | **1.09** |
| info | 7.54 | 4.32 | **1.40** | **1.12** |
| success | 7.92 | 4.11 | **1.38** | **1.11** |
| warning | 7.20 | **3.42** | **1.35** | **1.10** |
| danger | 7.03 | 4.09 | **1.32** | **1.15** |

The `bg` column is only a failure where the pill has no border, which is not how
these are built. The `border` column is the finding: all five sit around 1.3:1,
so the pill boundary against its own fill is invisible. `app/components/StatusBadge.tsx` renders `border-status-*-border
bg-status-status-*-bg text-status-*-fg`, so the border is the entire edge of the
pill against the white card. Both fail.

There are two badge implementations and both are live, which is its own finding.
`app/components/StatusBadge.tsx` uses the `--status-*` tokens and is imported
by nothing. `components/console/status-badge.tsx` uses Tailwind's stock palette
(`amber-100`/`sky-100`/`zinc-100`/`emerald-100`/`red-100`) and is imported by
ten admin pages. Those `fg` on `bg` pairs are better than the token ones, between
6.86 and 9.50, and their borders against their fills are also around 1.1 to 1.2,
so neither implementation has a visible boundary. Consolidate on the token
version and fix the border token once.

### 11. The footer seam, and the fix `DESIGN.md` proposes for it

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `.ft` `#E0E1E8` vs the white page | **1.30** | no visible edge |
| `--govuk-grey-2 #cecece` (the doc's proposed border) on `#E0E1E8` | **1.21** | still no visible edge |
| `--rw-navy #12133A` on `#E0E1E8` | 13.65 | passes |
| `--rw-navy #12133A` vs white | 17.80 | passes |

The footer text is all fine: navy on the grey is 13.65, `--rw-muted` is 5.26. The
problem is only the seam, and `DESIGN.md`'s `--govuk-grey-2` does not fix it on
this grey.

Two more in the same footer:

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `.ft:hover` `text-decoration-color: var(--rw-yellow)` | **1.11** | SC 1.4.11 fails |
| `.ft :focus-visible` `outline: 3px solid var(--rw-yellow)` | **1.11** | SC 2.4.11 fails unless the navy edge counts |

The focus rule does add `box-shadow: 0 0 0 1px var(--rw-navy)`, 13.65:1, so focus
survives. The hover underline does not: a yellow underline on grey is invisible,
and on hover it is the only cue that the link is a link.

### 12. Boarding pass and ticket paper

`--ticket-paper #e8dfcc` is a real surface with its own ink ramp, and most of it
passes.

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `#6b5d4a` on `#e8dfcc` (label, description, repo) | 4.82 | passes |
| `#241a0e` on `#e8dfcc` (title, body) | 12.90 | passes |
| `.boarding-notif` spine `#6b5d4a` on paper | 4.82 | passes |
| `[data-tone="alert"]` spine `#a12622` on paper | 5.63 | passes |
| `[data-tone="attention"]` spine `#006b3f` on paper | 4.99 | passes |
| focus `outline: 3px solid var(--color-pix-purple)` on paper | 4.99 | passes |
| `.boarding-awaiting` text and dashed border on paper | 4.99 | passes |
| `.boarding-barcode` rule `rgba(36,26,14,0.15)` on paper | **1.34** | SC 1.4.11 fails |
| `.boarding-links` rule, same colour | **1.34** | fails |
| `.boarding-seam::before` `rgba(36,26,14,0.4)` dashed | **2.37** | fails |
| stub caption `[data-tone="alert"]` `#ff00cc` on paper | **2.59** | fails |

The three rules at 1.34 to 2.37 are hairlines that only need to read as a line,
not convey state, except the seam. The seam is the drag target for tearing the
stub off, and 2.37:1 dashed does not read as a cut line. The magenta caption is
already covered under failure 2.

The notification spines inside the message dialog are worth stating separately
because the surface is different from the one the file suggests.
`MessageEnvelope.tsx:224` renders `TicketDialog variant="project"`, which
resolves to `gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket`
(`TicketDialog.tsx:88`), and `.gl-modal--ticket` is `#fffbf1`. So the spines and
heads sit on the receipt sheet, not on `#e8dfcc`, and they all pass: 6.18 for the
default spine, 7.22 for alert, 6.40 for attention, and the head text matches.

### 13. The journal sheet's translucent ink

The sheet is `#fffbf1` and every alpha is mixed against it, so the numbers move
with the alpha.

| Alpha | `#241a0e` at that alpha on `#fffbf1` | Where |
| --- | --- | --- |
| 0.35 | **2.18** | `.gl-input::placeholder`, `.gl-modal--journal .gl-textarea::placeholder` |
| 0.40 | **2.48** | `.jrnl-body::placeholder`, `.jrnl-empty` |
| 0.45 | **2.85** | `.jrnl-tools-note`, `.jrnl-count` |
| 0.55 | **3.82** | `.gl-modal--journal .gl-close`, `.gl-hint` |
| 0.60 | **4.46** | `.jrnl-lapse-meta` |
| 0.70 | 6.22 | `.gl-btn-ghost`, `.gl-btn-quiet` |

Placeholders have no minimum, so 0.35 and 0.40 are reported and not counted as
failures. The other four are real text and all four miss 4.5.

`.jrnl-empty` at 0.40 is not a placeholder in the intent of the word. It is the
message you get when a journal has no entries, and 2.48:1 is not readable.
`.jrnl-count` at 0.45 is the character counter. `--govuk-grey-4 #484949` is
6.38 on the sheet and is the token for all of these.

### 14. The count badge on the envelope

`message-envelope.css:41`, `MessageEnvelope.tsx:213`.

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `#fffbf1` count on `#006b3f` fill | 6.40 | passes |
| `#fffbf1` count on `#a12622` alert fill | 7.22 | passes |
| `#006b3f` fill vs the white `/me` page | 6.61 | passes |
| `#a12622` fill vs the white page | 7.46 | passes |
| `border: 1.5px solid var(--govuk-white)` vs the white page | **1.00** | SC 1.4.11 fails |

The badge is readable and findable. Its white ring is not, because the `/me`
page behind it is white too. The ring exists to separate the badge from the
envelope icon, which is itself a different colour, so it is doing that job
internally. It is only failing against the page, where the fill at 6.61 already
carries it. Worth noting, not worth fixing.

### 15. The coloured spines, counted properly

All three `.boarding-notif` tones pass on both grounds they appear on. There is
no failure here. Recorded because the brief asked.

| Tone | On `#fffbf1` (message dialog) | On `#e8dfcc` (pass card) |
| --- | --- | --- |
| default `#6b5d4a` | 6.18 | 4.82 |
| alert `#a12622` | 7.22 | 5.63 |
| attention `#006b3f` | 6.40 | 4.99 |

### 16. Dark-panel alpha that works, so the pattern is worth copying

`rgba(255,251,241,α)` on the dark surfaces, for contrast with the 0.35 to 0.55
ink alphas above.

| Alpha | On `#000000` | On `#161318` | On `#101014` |
| --- | --- | --- | --- |
| 0.40 | 3.57 | 3.74 | 3.74 |
| 0.50 | 5.14 | 5.17 | 5.19 |
| 0.70 | 9.66 | 9.06 | 9.23 |
| 0.78 | 12.03 | 11.04 | 11.29 |

The dark half of the system never drops below 4.5 for real text. The light half
does, and that is where the work is.

### 17. `rework.css` and the surfaces in the landing rework

`rework.css` is imported at `app/(site)/layout.tsx:7` and no `.rw-*` class
appears in any TS or TSX file. Those 800 lines are dead. The `.ft-*` classes in
the same file are live, because `Footer.tsx` uses them. So the footer's colours
are live and the rest of that file is not.

Recorded for completeness, and because a future contributor will read the file
and assume it works.

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `--rw-muted #55587A` on `--rw-paper #FFFDF5` | 6.73 | passes |
| `--rw-muted` on `--rw-white #FFFFFF` | 6.86 | passes |
| `--rw-muted #55587A` on `--rw-navy #12133A` | **2.60** | SC 1.4.3 fails |
| `--rw-muted` on `--rw-gray #E0E1E8` | 5.26 | passes |
| `--rw-red #D92B45` on `#FFFDF5` | 4.71 | passes |
| `--rw-red #D92B45` on `#12133A` | **3.71** | SC 1.4.3 fails |
| `--rw-red #D92B45` on `--rw-yellow #FFD21F` | **3.31** | fails |
| `--rw-yellow #FFD21F` outline on `#FFFDF5` | **1.42** | SC 2.4.11 fails without the navy edge |
| `#E0E1E8` vs the white page | 1.30 | no visible seam |

The `rw-*` palette is a second palette, which is the thing `DESIGN.md` says must
not happen. It survives in exactly one live place, the footer, and the footer
fails its own contrast checks in three places. Retiring the file removes all of
it at once.

## The palette itself

### Two pairs of tokens are the same colour

| Token | Resolves to | Same as |
| --- | --- | --- |
| `--govuk-focus` | `#ffdd00` | `--govuk-yellow`, exactly |
| `--color-pix-purple` | `#006b3f` | `--govuk-green`, exactly |

`--govuk-focus` duplicating `--govuk-yellow` is harmless and arguably clearer at
the call site, since "focus" is the job and "yellow" is the colour. `--govuk-
yellow` is documented as "never text on white, focus only", and the focus token
exists for the same job, so both names point at one value for one purpose.

`--color-pix-purple` being green is the other finding the brief asked about, and
it is covered on its own below.

### Three near-pairs that are not the same colour but read the same

| Pair | Mutual ratio | Note |
| --- | --- | --- |
| `--govuk-yellow #ffdd00` vs `--color-pix-yellow #ffee00` | **1.12** | 17 apart on the blue channel |
| `--govuk-grey-1 #f3f2f1` vs `--color-pix-ink #fffbf1` | **1.08** | 12 apart on the red channel |
| `--govuk-black #0b0c0c` vs `--color-pix-void #000000` | **1.07** | 11 apart |
| `--govuk-grey-2 #cecece` vs `--color-pix-lilac #efb9ff` | **1.02** | the grey and the lilac are hard to tell apart |
| `--hc-red #e33f54` vs `--govuk-red #d4351c` | 1.18 | both read as red; neither passes 4.5 for text reliably |

The two yellows matter most because both are used as focus rings on the same
kind of ground. `#ffee00` on the cream sheet is 1.16 and `#ffdd00` on the cream
sheet is 1.30, and both are meaningless without the black edge that
`DESIGN.md` already specifies. `--govuk-yellow` and `--color-pix-yellow` differ
by 17 in blue, which is nothing. They should be one token.

`--govuk-grey-1` and `--color-pix-ink` are 1.08 apart. Both are near-white fills.
A panel in one and a page in the other would be invisible, and the footer has
already been mistaken for one when the other was meant.

`--govuk-grey-2` and `--color-pix-lilac` at 1.02 is the sharpest. Lilac is
documented as unusable as text at 1.61 on white and grey-2 is the border colour
at 1.57. Put a lilac thing on a grey-2 border and nothing distinguishes them.

### Unused tokens

| Token | Value | Status |
| --- | --- | --- |
| `--color-pix-blue` | `#0084ff` | no utility, no `var()` |
| `--color-pix-line` | `rgba(0, 0, 0, 0.07)` | no utility, no `var()` |
| `--govuk-red-dark` | `#942514` | no `--color-*` utility |
| `--govuk-green-dark` | `#004e2d` | no `--color-*` utility, but `var()` is used in CSS |
| `--color-pix-lilac` | `#efb9ff` | 4 `text-pix-lilac` uses, all on the dark half |
| `--color-pix-blue` would fail as text | 3.66 on white | large-only, never used |

`--color-pix-blue #0084ff` measures 3.66 on white, so it would fail 4.5 as body
text and pass as a large heading. It is unused, which is fortunate.

### `--destructive` has no foreground

`:root` defines `--destructive: oklch(0.577 0.245 27.325)` and no
`--destructive-foreground`. Shadcn's button uses `text-primary-foreground`
(`#fafafa`) on the destructive fill.

| Candidate on `#e7000b` | Ratio |
| --- | --- |
| `--primary-foreground #fafafa` | 4.56 |
| `#ffffff` | 4.76 |
| `#0b0c0c` | 4.11 |
| `--govuk-red #d4351c` | 1.02 |

All four pass except the last, which is the one that would be tempting because it
looks right. Any of the first three works. `--govuk-white #ffffff` at 4.76 is the
palette's own answer.

For scale, the discord skin in the landing collage fails the same way, so the
issue is not confined to one file:

| Pair | Ratio | Criterion |
| --- | --- | --- |
| `#ffffff` on `#5865f2` `.ship-channel-header__icon` | **4.61** | SC 1.4.3 passes, thin margin |
| `#949ba4` `.ship-message__time` on `#313338` | 4.50 | passes, at the line |

Both are close enough to the threshold that they should be re-measured after any
change to either colour.

### `--muted-foreground` is the only console token that fails

Everything else in the shadcn set is fine on every surface it lands on:
`--foreground #0a0a0a` is 18.15 on the greyest panel,
`--secondary-foreground` and `--accent-foreground` are 16.42, `--ring` is 15.87.
`--muted-foreground #737373` at 4.34 on `--muted` is the exception, and
`--border #e5e5e5` at 1.15 on the same panel is the other.

## The surfaces that are not white

Every distinct background in the product, and what sits on it.

| Surface | Value | Where | What is on it | Verdict |
| --- | --- | --- | --- | --- |
| page | `#ffffff` | `globals.css:260` `body` | all body copy, links, tables, forms | clean |
| footer | `#E0E1E8` | `rework.css:738` `.ft`, via `Footer.tsx:56` | navy links and headings (13.65), muted credit (5.26) | text fine, seam 1.30, hover underline 1.11 |
| admin sidebar | `#fafafa` | `--sidebar oklch(0.985 0 0)` | `--sidebar-foreground` 18.96, muted 4.53 | ring at 2.48 |
| admin card | `#ffffff` | `--card oklch(1 0 0)` | `--card-foreground` 19.79, muted 4.73 | border at 1.26 |
| admin muted / secondary / accent | `#f5f5f5` | three tokens share it | hover rows, badge fills | muted text 4.34, border 1.15 |
| admin primary fill | `#171717` | `--primary oklch(0.205 0 0)` | `--primary-foreground #fafafa` at 17.16 | fine |
| admin popover / dialog | `#ffffff` | `--popover oklch(1 0 0)` | `--popover-foreground` 19.79 | border at 1.26 |
| admin destructive | `#e7000b` | `--destructive` | `text-primary-foreground` 4.56 | no foreground token |
| ticket card | `#e8dfcc` | `boarding-pass.css:2` `--ticket-paper` | `#241a0e` 12.90, `#6b5d4a` 4.82, spines 4.82 to 5.63 | magenta caption 2.59, rules 1.34 |
| ticket dialog / receipt sheet | `#fffbf1` | `globals.css:1693` `.gl-modal--ticket` | `#241a0e` 16.53, `#6b5d4a` 6.18, `#a12622` 7.22 | focus outline is `#241a0e`, 16.53, fine |
| journal sheet | `#fffbf1` | `globals.css:3012` `.jrnl-sheet` | `#241a0e` 16.53, `#2b2114` 15.27 | ink alphas 0.35 to 0.55 all fail |
| pix-card | `#161318` | `globals.css:1458` | `--color-pix-ink` 17.82, yellow 15.33, lilac 11.45, magenta 5.37 | border at 1.84 |
| pix-btn | `#000000` | `globals.css:1226` | ink 20.32, yellow 17.48 | fine |
| pix-btn--ink | `#fffbf1` | `globals.css:1243` | `--color-pix-void` at 20.32 | fine |
| pix-field | `#000000` | `globals.css:1517` | ink 20.32 | placeholder 3.57, border 2.95 |
| pix-popup | `#0b0b0b` | `globals.css:1545` | ink 19.05, yellow 16.39 | fine |
| gl-modal dark chrome | `#101014` | `globals.css:1560` | ink alphas, 3.74 to 18.37 | only reachable if a non-journal variant is ever used |
| gl-input | `#17171b` | `globals.css:1916` | ink at 0.92, 15.12 | border at 1.32 |
| me-tabs active | `#ffee00` | `globals.css:2177` | `--color-pix-void` at 17.48 | fine |
| photo collage | `#000000` | `globals.css:2618` | ink 20.32 | border at 1.26, hover at 1.17 |
| polaroid mount | `#fcfbf4` | `globals.css:2731` | cream caption would be 1.03 | no text is placed on it |
| discord channel | `#313338` | `globals.css:2784` | `#dbdee1` 9.36, `#f2f3f5` 11.39, `#949ba4` 4.50 | all pass, timestamp is at the line |
| discord embed | `#1e1f22` | `globals.css:2840` | `#dbdee1` 12.20 | fine |
| game-box | `#fff7e6` | `globals.css:1107` | black 15.31 | dotted border 2.01, orphan |
| game-popup | `#ffffff` | `globals.css:1141` | inherits the page | border `#ff902f` at 2.26, orphan |
| govuk-panel | `#0b0c0c` | `globals.css:325` | white 19.59 | fine |
| govuk-button fill | `#006b3f` | `globals.css:808` | white 6.61 | hover `#004e2d` white 9.87 |
| govuk-tag fill | `#1d70b8` | `globals.css:606` | white 5.17 | fine |
| start-now fill | `#ffdd00` | `globals.css:290` | black 14.55 | orphan class |
| govuk-error-summary | `#fdf3f4` | `globals.css:561` | `--hc-red` 3.78 | text fails, border passes |
| notification success | `#e8f5e9` | `globals.css:590` | inherits black, 13.16 | fine |
| notification warning | `#fff3cd` | `globals.css:594` | inherits black, 16.01 | yellow rule at 1.22 |
| journal-markdown code | `#f3f2f1` | `globals.css:1016` | black 17.52 | code border 1.41 |
| journal-markdown pre | `#0b0c0c` | `globals.css:1024` | white 19.59 | fine |
| rework paper | `#FFFDF5` | `rework.css:6` | navy 17.80 | dead |
| rework navy | `#12133A` | `rework.css:3` | white and yellow | dead |
| rework white card | `#FFFFFF` | `rework.css:494` | navy, muted | dead |
| status fills | 5 near-white tints | `globals.css:196` to `:219` | `fg` at 7.03 to 9.56 | borders at 1.32 to 1.40 |

The count matters for `DESIGN.md`'s claim that there is one palette. There are
roughly thirty distinct background colours. Twenty-six of them are inside the
`/me` pixel system, the ticket card and the two modals, which `DESIGN.md` itself
says is being retired rather than repaired.

## Non-text contrast specifically

| Thing | Ratio on its ground | Criterion | Where |
| --- | --- | --- | --- |
| `--govuk-grey-2` border | **1.57** | SC 1.4.11 | 6 rules in `globals.css` |
| `--border` | **1.26** | SC 1.4.11 | every console element, via `* { @apply border-border }` at line 2510 |
| `--sidebar-ring` | **2.48** | SC 2.4.11 | `globals.css:85` |
| focus yellow alone, white page | **1.35** | SC 2.4.11 | 3 rules, listed in failure 6 |
| focus yellow alone, cream sheet | **1.30** | SC 2.4.11 | 2 rules, listed in failure 6 |
| `border-pix-ink/20` | **1.84** on `#161318`, **1.01** on `#fffbf1` | SC 1.4.11 | `JournalEntryRow.tsx:142,159`, `ProjectCard.tsx:328,452`, `ImageUpload.tsx:67` |
| `.pix-card` border `rgba(255,251,241,0.22)` | **1.01** | SC 1.4.11 | `globals.css:1460` |
| `--status-*-border` on its fill | **1.32 to 1.40** | SC 1.4.11 | all five, `globals.css:198` to `:218` |
| `.boarding-barcode` rule | **1.34** | SC 1.4.11 | `boarding-pass.css:177,191` |
| `.boarding-seam` dashes | **2.37** | SC 1.4.11 | `boarding-pass.css:261`, and it is the drag target |
| `.gl-input` border | **1.32** | SC 1.4.11 | `globals.css:1918,1937` |
| `--rw-muted` on navy | **2.60** | SC 1.4.3 | `rework.css` eyebrow, dead |
| `.ft` hover underline | **1.11** | SC 1.4.11 | `rework.css:798,816,834` |
| `--govuk-yellow` rule on `#fff3cd` | **1.22** | SC 1.4.11 | `globals.css:540,595` |
| `.me-envelope-count` white ring | **1.00** | SC 1.4.11 | `message-envelope.css:50` |
| `.me-tabs` hover wash | **1.14** | SC 1.4.11 | `globals.css:1310` |
| `.photo-collage__piece` border | **1.26** | SC 1.4.11 | `globals.css:2654` |
| `.ship-channel-header` rule | **1.19** | SC 1.4.11 | `globals.css:2795` |
| `journal-markdown` img border | **1.57** | SC 1.4.11 | `globals.css:991` |
| `border-black/25` | **1.83** | SC 1.4.11 | `journal/page.tsx:76,90` |
| `#f59e0b` game-box dots | **2.01** | SC 1.4.11 | `globals.css:1123`, orphan |
| `#ff902f` game-popup border | **2.26** | SC 1.4.11 | `globals.css:1142`, orphan |

Things that pass and are worth keeping:

| Thing | Ratio | Criterion |
| --- | --- | --- |
| `--ring oklch(0.22 0 0)` at /50 | 3.33 on white, 3.26 on `#f5f5f5` | SC 2.4.11 |
| `--ring` at full strength | 17.31 on white | SC 2.4.11 |
| `--color-pix-purple` focus on the ticket paper | 4.99 | SC 2.4.11 |
| `--color-pix-purple` focus on the cream sheet | 6.40 | SC 2.4.11 |
| `.jrnl-body:focus-visible` black edge | 18.95 | SC 2.4.11 |
| `.gl-modal--journal .gl-close:focus-visible` black edge | 18.95 | SC 2.4.11 |
| `.gl-btn-*:focus-visible` black edges | 18.95 | SC 2.4.11 |
| `outline-govuk-blue` on `queue-table.tsx:274` | 5.17 | SC 2.4.11 |
| `--govuk-black` edge on the `start-now` green focus | needs the yellow fill, see failure 7 | |
| status dots on their fills, four of five | 4.09 to 5.05 | SC 1.4.11 |
| status `fg` on their fills | 7.03 to 9.56 | SC 1.4.3 |
| `StatusBadge` stock-palette `fg` on `bg` | 6.86 to 9.50 | SC 1.4.3 |

## The two things the brief asked me to check

### `--color-pix-ink` is both a background and a text colour

The name is load bearing, and wrong in a way that matters.

`DESIGN.md` says `--color-pix-ink` resolves to `--govuk-black` and "was cream".
It does not resolve to `--govuk-black`. `globals.css:234` declares
`--color-pix-ink: #fffbf1`, and nothing reassigns it. It is still cream. The
doc's claim that the token is now dark is false, which is why the doc's own
audit of this token cannot be trusted on the rest of the page either.

At each use it means something different:

| Use | Ratio | Works? |
| --- | --- | --- |
| text on `--color-pix-void #000000` | 20.32 | yes |
| text on `.pix-card #161318` | 17.82 | yes |
| text on the white page | **1.03** | no |
| background under `--color-pix-ink` text | **1.00** | no, this is failure 1 |

So it is a text colour for the dark half of `/me` and a paper colour for the
cream half, and those two uses are mutually exclusive on the same element. The
`--ink` name reads as "the dark colour", which is the opposite of the truth and
of the value. Every dark-half fix in this document is a move to
`--color-pix-void`, which is what the name was reaching for.

### `--color-pix-purple` is `#006b3f`, which is green

Confirmed. `globals.css:236`:

```css
--color-pix-purple: #006b3f;
```

`#006b3f` is `--govuk-green`, exactly. `DESIGN.md` is right about this one. The
comment at `globals.css:2238` to `:2241` records where it came from: the port
replaced the site2026 literal `#7d3bff` with `pix-purple`, and `pix-purple` was
already green by then. So the drift predates the port.

Every file that uses it, and what the name promises:

| File | Line | Use | Ratio | Works? |
| --- | --- | --- | --- | --- |
| `app/(site)/me/page.tsx` | 101 | `border-pix-purple/70` on the awaiting box | 3.33 | fails SC 1.4.11 |
| `app/(site)/me/page.tsx` | 102 | `text-pix-purple` heading | 6.14 | passes |
| `app/(site)/me/page.tsx` | 115, 128 | `border-pix-purple` on two alert boxes | 5.68 | passes |
| `app/(site)/me/page.tsx` | 118, 131 | `text-pix-purple` headings | 5.68 | passes |
| `app/(site)/me/ProjectForm.tsx` | 261 | `text-pix-purple` link | 6.61 | passes |
| `app/(site)/me/leaderboard/page.tsx` | 42 | `border-pix-purple` ring on the avatar | 4.84 | passes |
| `app/(site)/me/leaderboard/page.tsx` | 42 | `text-pix-purple` initials | 4.84 | passes |
| `app/(site)/welcome/page.tsx` | 23 | `text-pix-purple` eyebrow | 6.61 | passes |
| `app/(site)/welcome/WelcomeForm.tsx` | 46 | selected `border-pix-purple` | 6.61 | passes |
| `app/(site)/welcome/WelcomeForm.tsx` | 83 | `focus:border-pix-purple` | 6.61 | passes |
| `app/globals.css` | 1255, 1665, 1991, 2017, 2414, 3169, 3059, 3089, 1959 | CSS, including four focus rings | 4.99 to 6.40 | passes |
| `app/(site)/me/boarding-pass.css` | 77, 108, 119, 206, 233, 269, 312, 324, 328, 335, 375 | CSS, three focus rings | 4.99 | passes |
| `app/(site)/me/message-envelope.css` | 52 | `.me-envelope-count` fill | 6.40 | passes |
| `app/(site)/me/layout.tsx`, `globals.css` `PageCard`, `page.tsx` | 42 | fills and borders | 3.33 to 6.61 | one fails |

Eleven TSX call sites and roughly thirty CSS references. What a reader expects:
`#7d3bff`, the literal the comment records as the original. That value measures
5.33 on white, 3.46 on `.pix-card` and 4.02 on the ticket paper, so it is not a
straight swap either. On the dark half green at 2.78 to 2.98 fails, where the
original purple passes at 3.46.

`DESIGN.md` says to rename legacy usages to the `--govuk-*` token while you are
in the file. That is the right instruction and it is what fix 4 below does. It
also says "Do not add new usages", and there are still new ones:
`boarding-pass.css` uses `--color-pix-purple` for three focus rings and
`message-envelope.css` uses it for the badge fill.

The name is not load bearing anywhere. No TSX file has a variable called
`pix-purple`; every use is a Tailwind utility or a `var()` that resolves
immediately. Renaming the token and the eleven utilities is mechanical.

## The proposed diffs

Nothing below has been applied. Apply in this order; 1 through 4 are the
severity-ordered fixes, 5 through 9 are the palette corrections, 10 is the
cleanup.

### 1. Footer seam. The doc's fix does not work on the real grey

`--govuk-grey-2` on `#E0E1E8` is 1.21:1. Use the navy the footer already has.

```diff
--- a/app/(site)/landing/rework.css
+++ b/app/(site)/landing/rework.css
@@
 .ft {
   background: var(--rw-gray);
   color: var(--rw-navy);
+  border-top: 2px solid var(--rw-navy);
   padding-top: 96px;
   padding-bottom: 24px;
 }
```

If you would rather not keep the `--rw-*` names, the same border in
`--govuk-black` is 15.02:1 on `#E0E1E8` and also passes. And the yellow hover
underline, which is 1.11:1:

```diff
--- a/app/(site)/landing/rework.css
+++ b/app/(site)/landing/rework.css
@@
 .ft-link:hover {
   text-decoration: underline;
-  text-decoration-color: var(--rw-yellow);
+  text-decoration-color: var(--rw-navy);
   text-decoration-thickness: 2px;
   text-underline-offset: 4px;
 }
```

Same change at `.ft-textlink:hover` (line 812) and `.ft-credit a` (line 828).

### 2. `--sidebar-ring` was left behind

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
-  --sidebar-ring: oklch(0.708 0 0);
+  --sidebar-ring: var(--ring);
 }
```

### 3. Yellow focus rings that lost the black edge

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
 .jrnl-lapse-card:focus-visible,
 .jrnl-lapse-more:focus-visible {
   outline: 3px solid var(--govuk-focus);
   outline-offset: 2px;
+  box-shadow: 0 0 0 2px var(--govuk-black);
 }
@@
 .jrnl-submit:focus-visible {
   outline: 3px solid var(--govuk-focus);
   outline-offset: 2px;
+  box-shadow: 0 0 0 2px var(--govuk-black);
 }
```

`DataTable.tsx:60` sets `focus-visible:outline-none`, so it needs the edge to
carry focus at all:

```diff
--- a/app/components/DataTable.tsx
+++ b/app/components/DataTable.tsx
@@
-        className="flex items-center gap-1 w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-govuk-focus"
+        className="flex items-center gap-1 w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:shadow-[0_0_0_2px_var(--govuk-black)]"
```

`--ring` at full strength is 17.31:1 on white. Delete the duplicate
`focus-visible:ring-2` if you would rather not carry it twice.

### 4. Move the error reds off `--hc-red`

`#e33f54` is 4.11:1 on white. `--govuk-red #d4351c` is 4.86. Same rule at 4.46
on `#fdf3f4`, which is the error summary fill.

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
 .govuk-error-summary {
   background: #fdf3f4;
-  border: 2px solid var(--hc-red);
+  border: 2px solid var(--govuk-red);
@@
 .govuk-error-summary__title {
-  color: var(--hc-red);
+  color: var(--govuk-red);
@@
 .govuk-error-summary__list a {
-  color: var(--hc-red);
+  color: var(--govuk-red);
@@
 .govuk-notification-banner--error {
   background: #fdf3f4;
-  border-left: 4px solid var(--hc-red);
+  border-left: 4px solid var(--govuk-red);
 }
```

The brand uses `--hc-red` for `.hero-accent`, `.tl-dot` and `.footer-accent`,
which are all non-text and all pass at 4.11:1. Those can stay. If you would
rather have one red everywhere, `.text-hc` (line 284) and the `.hc-*` colour
utilities in the 30 TSX sites are the rest.

### 5. `--color-pix-purple` to `--govuk-green`

`DESIGN.md`'s own instruction. Eleven TSX utilities and about thirty CSS
references. In `globals.css` the `@theme` block becomes:

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
   /* ---- Embassy Pixel theme (the /me section, ported from site2026) ---- */
+  /* --color-pix-purple used to resolve to --govuk-green. It was green from
+     the day it was introduced: the port replaced the site2026 literal
+     #7d3bff with pix-purple, which had already been retargeted. Six TSX files
+     and four CSS files still reached for the purple name. Renamed to the
+     green it has always been. */
   @theme inline {
-  --color-pix-purple: #006b3f;
+  --color-pix-green: var(--govuk-green);
```

Then in every file that uses it, `--color-pix-purple` to `--color-pix-green` and
`pix-purple` to `pix-green`. The call sites are the eleven TSX lines and the CSS
in `globals.css` (1255, 1665, 1959, 1991, 2017, 2414, 3059, 3089, 3169),
`boarding-pass.css` (77, 108, 119, 206, 233, 269, 312, 324, 328, 335, 375) and
`message-envelope.css:52`.

`DESIGN.md` says no comments in `.css`. The block above is a comment and would
break the house rule. Drop it and record the rename in the commit message, which
is where `CODE_STYLE.md` says a decision goes:

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
   @theme inline {
-  --color-pix-purple: #006b3f;
+  --color-pix-green: var(--govuk-green);
```

### 6. `--color-pix-magenta` on light grounds only

Magenta passes on `#000000` and `#161318`. It fails on white, cream and ticket
paper. `#a12622` is already the paper red in `boarding-pass.css` and passes
everywhere the light surfaces need.

On the dark half, leave it. On the light half:

```diff
--- a/app/(site)/me/boarding-pass.css
+++ b/app/(site)/me/boarding-pass.css
@@
-.boarding-stub-caption[data-tone="alert"] { color: var(--color-pix-magenta); }
+.boarding-stub-caption[data-tone="alert"] { color: #a12622; }
```

That is the one place magenta is text on the ticket paper, at 2.59:1.

For the thirteen `text-pix-magenta` and five `border-pix-magenta` uses in
`app/(site)/me/`, decide per site rather than blanket-replacing. The two that sit
on the white page or the cream sheet (`ImageUpload.tsx:73,104`,
`InlineImageButton.tsx:58`, `ProjectForm.tsx:349`,
`JournalEntryEditForm.tsx:151,171`) need `#a12622`. The ones inside `.pix-card`
pass as they are. `ImageUpload.tsx:73` is the `×` on a magenta fill, which is a
different problem: white on `#ff00cc` is 3.43:1, so the glyph needs the fill
darkened rather than the glyph lightened:

```diff
--- a/app/(site)/me/ImageUpload.tsx
+++ b/app/(site)/me/ImageUpload.tsx
@@
-className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center border-2 border-pix-ink bg-pix-magenta font-inconsolata text-xs font-bold text-white"
+className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center border-2 border-pix-ink bg-pix-void font-inconsolata text-xs font-bold text-white"
```

Black at 20.32:1 on void, against the current 3.43:1 on magenta.

### 7. The journal sheet's translucent ink

Four real text values between 0.40 and 0.55 alpha, all under 4.5:1 on `#fffbf1`.
`--govuk-grey-4 #484949` is 8.74 on the sheet.

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
 .jrnl-tools-note {
   font-family: var(--font-inconsolata), monospace;
   font-size: 0.65rem;
   letter-spacing: 0.08em;
-  color: rgba(36, 26, 14, 0.45);
+  color: #6b5d4a;
 }
@@
 .jrnl-count {
   margin-left: auto;
   font-family: var(--font-inconsolata), monospace;
   font-size: 0.65rem;
   font-weight: 700;
   letter-spacing: 0.1em;
   text-transform: uppercase;
-  color: rgba(36, 26, 14, 0.45);
+  color: #6b5d4a;
 }
@@
 .jrnl-empty {
-  color: rgba(36, 26, 14, 0.4);
+  color: #6b5d4a;
   font-family: var(--font-inconsolata), monospace;
   font-size: 0.875rem;
   padding: 12px 0;
 }
```

`#6b5d4a` is 6.18:1 on the sheet and is already the muted ink for the ticket
card, so this keeps one ramp. Two more at the same alpha, in the journal
dialog:

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
 .gl-modal--journal .gl-close {
-  color: rgba(36, 26, 14, 0.55);
+  color: #6b5d4a;
 }
@@
 .gl-modal--journal .gl-hint {
-  color: rgba(36, 26, 14, 0.55);
+  color: #6b5d4a;
 }
```

The placeholders at 0.35 and 0.40 have no minimum. Leave them, or raise them to
4.5 for consistency with the rest of the sheet at 0.70.

### 8. `--muted-foreground` on the muted panel

4.34:1. `--govuk-grey-4 #484949` is 8.28 on the same `#f5f5f5`.

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
-  --muted-foreground: oklch(0.556 0 0);
+  --muted-foreground: var(--govuk-grey-4);
```

That also moves `--chart-2`, which shares the value, and `--sidebar-ring` in the
`.dark` block, neither of which is on a light ground in practice.

### 9. `--hc-blue` at 2.20:1

`RecipientProgressTracker.tsx` uses it three ways and all three fail.

```diff
--- a/app/(site)/recipient/[token]/_components/RecipientProgressTracker.tsx
+++ b/app/(site)/recipient/[token]/_components/RecipientProgressTracker.tsx
@@
                   isCompleted
                     ? "text-hc-red"
                     : isCurrent
-                    ? "text-hc-blue"
+                    ? "text-govuk-blue"
                     : "text-govuk-grey-4"
@@
                     isCompleted
                       ? "bg-hc-red border-hc-red text-white"
                       : isCurrent
-                      ? "bg-hc-blue border-hc-blue text-white"
+                      ? "bg-govuk-blue border-govuk-blue text-white"
                       : "bg-white border-govuk-grey-4 text-govuk-grey-4"
```

`#1d70b8` with white text is 5.17:1, and `--govuk-blue` on white is 5.17:1. Both
of the three failures clear at once.

### 10. The invisible lapse title

`JournalEntryRow.tsx:175`.

```diff
--- a/app/(site)/me/JournalEntryRow.tsx
+++ b/app/(site)/me/JournalEntryRow.tsx
@@
-                    <span className="block truncate font-inconsolata text-xs font-bold text-pix-ink">
+                    <span className="block truncate font-inconsolata text-xs font-bold text-pix-void">
                       {lapse.title}
                     </span>
```

1.00:1 becomes 20.32:1. The caption below it is lilac on the same cream at
1.56:1, so it needs the companion change:

```diff
--- a/app/(site)/me/JournalEntryRow.tsx
+++ b/app/(site)/me/JournalEntryRow.tsx
@@
-                    <span className="block font-inconsolata text-[0.62rem] uppercase tracking-[0.12em] text-pix-lilac group-hover:text-pix-yellow">
+                    <span className="block font-inconsolata text-[0.62rem] uppercase tracking-[0.12em] text-govuk-blue group-hover:text-govuk-blue-hover">
                       watch lapse ↗
                     </span>
```

`--govuk-blue #1d70b8` on `#fffbf1` is 5.00:1. `--govuk-blue-hover #0f385c` is
the hover step the palette already defines.

The `border-pix-ink/20` on that anchor is 1.00:1 as well, for the same reason,
and needs `border-pix-ink/40` or a dark border:

```diff
--- a/app/(site)/me/JournalEntryRow.tsx
+++ b/app/(site)/me/JournalEntryRow.tsx
@@
-                  className="group flex items-center gap-3 border-2 border-pix-ink/20 bg-pix-ink p-2 text-left"
+                  className="group flex items-center gap-3 border-2 border-pix-void/30 bg-pix-ink p-2 text-left"
```

`--color-pix-void` at 30% on `#fffbf1` measures 3.51:1, which clears SC 1.4.11.

### 11. `--border` and `--govuk-grey-2`

Both are under 3:1 on white, and `--border` is applied to every element in the
product by `* { @apply border-border }` at line 2510. `#767676` is GOV.UK's own
accessible-border grey and clears 4.5:1 on white, so it can carry text too.

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
-  --border: oklch(0.922 0 0);
-  --input: oklch(0.922 0 0);
+  --border: #767676;
+  --input: #767676;
```

That is a large visual change: it makes every console divider and every input
outline substantially darker than the design intends. If the house look is the
priority, the honest position is that the light hairlines are decorative and the
one place a border genuinely carries state is the status pill, which has its own
tokens. In that case fix the status borders and leave `--border`:

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
-  --color-status-neutral-border: oklch(0.88 0.005 260);
+  --color-status-neutral-border: oklch(0.62 0.01 260);
```

`oklch(0.62 0.01 260)` is 4.06:1 on `#f4f5f7`. The other four need the same
treatment, and `status-warning-dot` at 3.42:1 needs `oklch(0.55 0.14 65)`, which
is 4.34:1 on `#fff3d8`.

### 12. `text-govuk-grey-2` used as text

```diff
--- a/app/(site)/logout/page.tsx
+++ b/app/(site)/logout/page.tsx
@@
-  ... text-govuk-grey-2 ...
+  ... text-govuk-grey-4 ...
```

1.57:1 to 9.03:1. `RecipientLayout.tsx:20` also uses it but on
`bg-govuk-black`, where it is 14.12:1 and correct.

### 13. `start-now--green:focus-visible`

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
 .start-now.start-now--green:focus-visible {
-  color: var(--govuk-black) !important;
+  background-color: var(--govuk-focus) !important;
+  color: var(--govuk-black) !important;
 }
```

Black on the yellow focus fill is 14.55:1, against 2.96:1 on green. The base
`.start-now:focus-visible` already sets that fill; the `--green` variant
overrode only the colour. Both `.start-now` and `.start-now--green` are orphans,
so this is a fix for code nothing renders. Worth doing so the next person does
not reach for the class and inherit the bug.

## What I could not measure

**Rendered pixels.** Everything here is computed from the source, not sampled
from a browser. Compositing is modelled as gamma-encoded sRGB with clipping,
which matches a browser for `rgb()`, `rgba()`, hex and `oklch()` with an alpha.
`color-mix()`, `filter: brightness()` and backdrop-filter effects are not
modelled at all. `gl-btn-primary:hover` uses `filter: brightness(1.08)` and
`gl-btn-ghost:hover` changes colour and border together, so their hover states
have no single ratio.

**Backdrop-filter and mix-blend-mode.** `.rw-card__media img` uses
`mix-blend-mode: multiply` over `#FFD21F`. The result depends on the image.

**Text rendered over images.** `.photo-collage__card--ships` is a literal
Discord skin at `#313338` with a fake avatar and timestamps. Those numbers are
real and they all pass, though the timestamp sits exactly on 4.50:1, and the
whole block is decoration standing in for a screenshot.

**The `.me-envelope-count` glyph.** The badge measures fine at 6.40:1 but the
count is `aria-hidden="true"` (`MessageEnvelope.tsx:213`) and the accessible
name comes from `aria-label={noticeSummary(groups)}` on the button. So the number
inside the badge is not read by a screen reader. That is a labelling decision
rather than a contrast one, but it means the contrast figure above is for sighted
users only.

**Alpha over images.** `DitherBand` and the glider shader paint computed
pixels. `GliderHero.tsx:42` passes `cellColor: [0, 107/255, 63/255]`, which is
`#006b3f` again, and the shader dithers it against whatever is behind it, so no
single ratio applies.

**Which `gl-modal` variant renders.** `TicketDialog.tsx` only ever builds
`gl-modal--journal`, so the dark `#101014` chrome at lines 1559 to 2000 has no
live consumer. I measured it anyway in case it comes back, but nothing
currently renders it.

**Font rendering.** Ratios assume the WCAG formula on sRGB values, which is
what the criteria specify. Actual glyph antialiasing and the 4.5:1 threshold
for text under 18.66px do not account for weight, size beyond the large-text
threshold, or the display faces. The pixel and display faces used on `/me`
headings have tighter counters than Inter, so their effective contrast at a
given colour pair is worse than the computed figure.

**Interaction states I could not confirm reachable.** `BuyItemForm.tsx:94`
pairs a yellow focus outline with the disabled grey on the same element. A
disabled `<select>` cannot be focused, so the pair cannot paint. I have left it
out of the failure count for that reason, but it is fragile.

**The `.ft` footer under `/me`.** `Footer.tsx:56` adds `ft--grid`, which layers
`rgba(18, 19, 58, 0.07)` lines at a 10px pitch over `#E0E1E8`. The grid lines
composite to 1.15:1 against the fill. That is texture, not state, so it is not a
failure, but it is also invisible, which means the `--grid` variant differs from
plain `.ft` in no way a reader can see.

**One number in the brief I could not reproduce either.** The brief lists
"the footer grey against the white page, 1.30". That figure does match
`--rw-gray #E0E1E8` against white exactly. So the number is right and the token
it was attributed to is wrong, which is the opposite of the error in
`DESIGN.md` itself, where the same 1.30 sits next to `--govuk-grey-1`.
