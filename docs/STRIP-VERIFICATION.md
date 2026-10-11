# Did the comment strip change any behaviour?

A mechanical check that removing every comment from `.ts`, `.tsx` and `.css`
left the code doing the same thing. Four independent comparisons, then the
eslint census, then the specific hazards called out in the brief.

Base for every comparison is `c92cc5a`, the commit that introduced the
no-comments rule. That is the last commit before any stripping started.
Snapshot taken at `ff8c941`, working tree copied to a scratch directory first
so the numbers describe one instant rather than a moving target. Other agents
were committing throughout; the tree changed under me four times and I
re-took the snapshot each time.

## The headline

**222 of 275 code files are provably identical to their pre-strip version.
53 differ, and not one of those 53 is a comment removal artefact.** Every one
is another agent's deliberate work: a palette migration off the pixel classes
onto the GOV.UK tokens, an em-dash sweep through user-facing copy, a
`PageHeader` and `SelectField` extraction, and three real behaviour commits.
The stripping itself is clean.

Two things did break, and both are outside the comment strip:

| What | Where | Why it matters |
| --- | --- | --- |
| A line of a template literal was deleted | `app/(dashboard)/dashboard/ApiIntegrationPanel.tsx:68` | The first line of the integration snippet a maker copies is gone |
| An `eslint-disable-next-line no-console` was deleted | `app/(site)/me/error.tsx:14` | `no-console` is re-enabled over a `console.error` that is still there |

Both are detailed below.

## Method

Four passes over each file, using the repo's own TypeScript 5.9.3. Comments
never enter any stream, because the parse tree has no nodes for them. JSDoc is
skipped explicitly, since the parser attaches it to the node it documents.

| Pass | What it compares | What it is blind to |
| --- | --- | --- |
| `strict` | Every leaf token in source order: punctuation, keywords, identifiers, string and template text, numbers, regexes | Nothing. Reformatting shows as noise |
| `loose` | The same, but a string literal in JSX position (`{" "}`) is folded into the surrounding text run | Nothing that matters |
| `render` | Each outermost JSX tree collapsed to one token: the tag, every prop, and the rendered child text | JSX layout and `{" "}` placement |
| `shape` | The recursive parse tree: node kinds plus identifier and literal text, with separator punctuation dropped | Formatter noise only: trailing commas, semicolons, reflowed parens |
| `parse` | `parseDiagnostics` on both versions | Catches a file that stopped parsing |

A file passes when **any** stream pass reports it identical, provided the
parse diagnostics are unchanged. A file with changed parse diagnostics is a
break regardless of what the tokens say.

I built controls first, because a verifier that cannot fail proves nothing.
35 cases in `/tmp/opencode/stripverify/controls.mjs`, 15 CSS controls, 9
template controls. Each declares which passes must call a pair equal and which
must call it different. A moved `{" "}` must be equal; a deleted spacer must
not; `(a + b) * c` against `a + b * c` must differ; a lost `//` inside a
template literal must differ. All 59 pass. Two of them found real bugs in my
own tooling first, both worth recording:

- `node.getText()` skips leading trivia, so it silently ate the leading space
  in a JSX text run. Fixed by reading `node.pos` to `node.end` off the source.
- The AST-shape pass could not see a missing `}` , because `CloseBraceToken` is
  one of the separators it drops. That is what the parse gate is for, and the
  control now names it explicitly.

### Normalisation rules, stated exactly

1. **Comments and all trivia are excluded, not stripped by regex.** Both
   versions go through `ts.createSourceFile`. The parse tree contains no
   comment nodes. JSDoc nodes are skipped by kind range, since the parser
   attaches them as children of the node they document.
2. **JSX text children compare by rendered value.** Text runs are buffered
   across adjacent `JsxText` siblings and normalised with Babel's
   `cleanJSXElementLiteralChild`: whitespace-only lines and their newlines
   collapse, interior newlines become one space, tabs become spaces. Reindenting
   a paragraph is not a difference. A run that renders empty emits an empty
   token rather than nothing, so the comparison stays positionally honest.
3. **A JSX comment expression is discounted whole, braces included.** A
   `JsxExpression` with no expression is skipped entirely. I verified with a
   separate scanner pass that all 76 discounted expressions contained nothing
   but comments and whitespace, so none was a real expression quietly dropped.
4. **A comment on the same line as code leaves the code token byte-identical.**
   39 cases in the repo are trailing comments, for example
   `lib/analytics-consent.ts:4` was `const MAX_AGE_SECONDS = 60 * 60 * 24 * 180; // 180 days`.
   The token stream before and after is the same sequence.
5. **Template literals compare on both halves.** The text chunks are
   `TemplateHead` / `TemplateMiddle` / `TemplateTail` / `NoSubstitutionTemplateLiteral`
   tokens carrying the raw source between the delimiters, byte for byte. The
   substitutions between them are ordinary expressions and produce their own
   tokens. Separately, every literal in the repo was extracted and aligned
   (see below).
6. **Type-only constructs, decorators and generics are all significant.** A
   dropped `: string`, a dropped `@dec()` and a dropped `<string, number>` are
   all differences, and each has a control. `shape` keeps `ColonToken`,
   `QuestionDotToken`, `HeritageClause` and `TypeReference` nodes, and drops
   only `;` `,` `(` `)` `[` `]` `{` `}` and `?.`.

## Results, code

| Measure | Number |
| --- | --- |
| `.ts` / `.tsx` / `.mjs` files checked | 275 |
| Token-identical (any pass) | 222 |
| Differing | 53 |
| Parse breaks | 0 |
| Parse diagnostics changed | 0 |
| Files identical on the strict pass alone | 222 |
| JSX comment expressions discounted | 76 |
| ...of those, verified comment-only | 76 |
| Template literals in the changed set | 87 |
| Total tokens compared | 257,904 before, 257,886 after |
| Files deleted since the base | 3 |

The 25 files that differ on `strict` but match on `shape` are a formatter's
work: added semicolons in `components/ui/*`, trailing commas, reflowed arrow
parameters. `app/components/confirm-action.tsx` is the one interesting case.
It moved a `{" "}` from before an element to after it:

```
-            Type{" "}
-            <span className="font-mono text-foreground">{expected}</span> to confirm
+            Type <span className="font-mono text-foreground">{expected}</span>{" "}
+            to confirm
```

`render` calls it identical, which is right: the browser receives the same
characters in the same order.

### The 53 that differ, and who owns each

I traced every one back to the commit or the in-flight change that made it.
None is attributable to comment removal.

| Cause | Files | Commits or agent |
| --- | --- | --- |
| Palette migration, `pix-*` and `hc-*` to `govuk-*` | 22 | in-flight, uncommitted |
| User-facing copy, em dash to full stop | 8 | in-flight, plus `3f1e732` |
| `PageHeader` and `SelectField` extraction | 4 | in-flight, uncommitted |
| Real behaviour commits | 3 | `2c944a0`, see below |
| Landing palette retirement | 1 | `42f472d` |
| Admin PII fix | 13 | `0b1c32f` |
| The template literal break | 1 | **the strip** |
| The eslint directive break | 1 | **the strip** |

`2c944a0` changed `MAX_REVIEWABLE_HOURS` from 100,000 to 2,000, rewrote
`creditsForHours` to refuse rather than clamp, and parametrised a SQL column
name in `lib/order-batches.ts`. Real changes, all deliberate, all recorded in
the commit message.

I also verified the one committed strip on its own, `630865e`, parent to child,
77 files: 77 token-identical, 0 different, 0 added or deleted, 0 parse breaks.
That agent's claim holds.

## Results, CSS

Compared after comment removal with a CSS-aware scanner, not a regex: strings
and `url()` contents are protected, comments collapse to nothing or to a single
newline, then the file is tokenised into selectors, at-rules, hashes,
identifiers-with-units, punctuation and strings. A `;` immediately before `}`
is dropped from both sides, since it is optional and a formatter is free to
remove it. 14 controls, all pass.

| File | Identical | Tokens | Comments stripped, base then now | Leftover `/*` |
| --- | --- | --- | --- | --- |
| `app/globals.css` | no | 13,203 to 13,211 | 131, 131 | 0 |
| `app/(site)/me/boarding-pass.css` | no | 1,985 to 1,678 | 23, 0 | 0 |
| `app/(site)/me/message-envelope.css` | no | 286 to 295 | 11, 0 | 0 |
| `app/(site)/landing/rework.css` | no | 4,344 to 471 | 23, 0 | 0 |

None of the four is identical, and none of that is the strip either. Three were
rewritten for the palette (`--color-pix-purple` to `--govuk-green` and so on),
`rework.css` was largely deleted by `42f472d`, and `globals.css` was never
touched by the strip at all. All 131 of its comments are still there, which is
correct: `globals.css` was not in the strip's scope.

The three that were in scope now carry zero `/*`, so the strip reached all of
them. No half-stripped comment survives anywhere in the repo.

## The 16 eslint directives

All 16 existed at `c92cc5a`. **13 survive. 2 are gone. 1 of those 2 went with a
deleted file; 1 was deleted on its own.**

The paired one is intact. `app/components/DataTable.tsx` had
`/* eslint-disable jsx-a11y/role-supports-aria-props */` at line 7 and
`/* eslint-enable jsx-a11y/role-supports-aria-props */` at line 242. They are
now lines 6 and 241, same file, same order, same rule, same span of 235 lines.
Removing one of the pair would have silently re-enabled the rule across the
whole file; neither was removed.

Ten moved up by a few lines as the comments above them went. **Every one is
still attached to the same code.** I checked this by resolving what each
`disable-next-line` governs, which is the next non-blank line, and comparing
that line's text on both sides. Zero changed target.

The two losses:

**1. `app/(site)/landing/DitheredPhoto.tsx`, both of its directives.** The file
had two `eslint-disable-next-line @next/next/no-img-element` directives, at
lines 10 and 18. The whole file was deleted by `42f472d`, which is a deliberate
landing refactor, not the strip. Nothing imports `DitheredPhoto` and the
`.dphoto` CSS classes are still in `globals.css`, so nothing broke. The census
reports one missing rather than two because it keys on file, rule and
directive and the two were identical.

**2. `app/(site)/me/error.tsx:14`, `// eslint-disable-next-line no-console`.
This is the real one.** The directive is gone. The code it was protecting is
not:

```tsx
  useEffect(() => {
    console.error("[me] render failed", error);   // line 14, no directive above it
  }, [error]);
```

At the base, line 19 read `// eslint-disable-next-line no-console` immediately
above that `console.error`. Someone deleted the directive and left the
statement. `no-console` is not configured in `eslint.config.mjs`, so nothing
warns today, but the moment anyone adds the rule this page fails lint, and the
one place a maker is told their submission is safe now logs to the console
unguarded.

**The correct content of `app/(site)/me/error.tsx`, line 14, is:**

```tsx
    // eslint-disable-next-line no-console
    console.error("[me] render failed", error);
```

I have not made this change. It is not mine to make.

## Accidental-deletion probes

Run on both versions, so only a change in the count is a finding.

| Probe | Result |
| --- | --- |
| Parse diagnostics | 0 in both, across all 275 files |
| `catch` with no binding | 44 in both, no new ones |
| Empty block | 23 in both, no new ones |
| Empty function body | 0 in both |
| Unbalanced quote on a line containing `//` | 0 |
| Brace balance, full state machine | 1 file changed, see below |

The brace walk reports 14 files as unbalanced in *both* versions. That is a
limitation of the scanner, not a change: it does not model `${}` nesting inside
a template. Only one file's balance actually moved, `lib/order-batches.test.ts`,
from 0 to 2. That file parses with zero diagnostics and is a new test file added
after the base, so it never went through the strip. I am not reporting it as a
break.

Twelve files show a changed count of "lone close brace" lines. Every one of
them is a false positive from my own probe reading a JSX expression container
as a brace pair. I checked the highest count, `components/ui/sidebar.tsx` at 3
becoming 27, and the extra hits are all `}` lines that close a JSX attribute
expression whose `{` is on an earlier line the probe had already consumed.

No orphaned artefacts of the kind the brief described. No code lost its
reference to a removed comment's subject.

## Template literals and raw SQL

This is the hazard the brief called out, and it is where the one real break
lives.

Every template literal in every tracked code file, extracted from the parse
tree with its raw text between the delimiters, then aligned between the two
versions by longest common subsequence so that a literal added or removed
elsewhere in a file does not read as a content change.

| Measure | Number |
| --- | --- |
| Files scanned | 386 |
| Template literals | 2,429 at the base, 2,425 now |
| Files byte-identical | 377 |
| Files with a literal added or removed | 7 |
| **Literals whose content changed** | **1** |

Restricting to literals that actually contain SQL:

| Measure | Number |
| --- | --- |
| Files with SQL in a template | 34 |
| Byte-identical | 34 |
| `--` or `//` lines inside SQL, base then now | 34, 34 |
| Files where that count moved | 0 |

`lib/prisma.ts` and `lib/airtable-sync.ts` specifically: both byte-identical,
zero `--` or `//` inside their SQL in either version. `app/actions/*` and
`scripts/*` are in the 34 and none of them moved.

Two libraries carry `--` and `//` inside SQL as string content and both are
untouched. `lib/rate-limit.ts` has 6 such lines explaining why `PTTL` is left
alone when a key has no expiry. `lib/pixel/gliderSim.ts` has 26. All 34 lines
survived.

### The one template literal that changed

`app/(dashboard)/dashboard/ApiIntegrationPanel.tsx`, line 68.

The template literal builds the JavaScript snippet a maker copies into their
shop checkout. At the base it opened like this:

```tsx
  const script = fullKey
    ? `// On your YSWS shop checkout:
const key = "${fullKey}";
```

Now it opens like this:

```tsx
  const script = fullKey
    ? `
const key = "${fullKey}";
```

The strip deleted `// On your YSWS shop checkout:` as if it were a comment. It
is not a comment. It is the first line of a string the user copies, and it is
the only line that tells them what they are looking at.

**The correct content of line 68 is:**

```
    ? `// On your YSWS shop checkout:
```

with the backtick on the same line, exactly as at the base.

The base template is 4 literals, now 4, with 3 matching and this one changed
in place. It is still wrong in the live tree.

## What I could not check

The working tree kept moving. `HEAD` advanced five times while I worked, from
`c0061d0` to `ff8c941`, and 189 paths were uncommitted at the last snapshot. My
numbers describe the snapshot at `18:15:57` against `ff8c941`. Re-run against a
later commit and the file count will differ.

I did not run `tsc`, `lint`, `test` or `build`. They would have been read-only
in effect but they write to `.next/` and the brief told me not to run
codegen or formatters.

## Method, for reproduction

The tooling is in `/tmp/opencode/stripverify/`, outside the repo:

| File | Does |
| --- | --- |
| `tokens.mjs` | The four passes and the JSX rendered-value normalisation |
| `controls.mjs` | 35 controls with declared expectations |
| `compare3.mjs` | Runs all passes over a file set, buckets the verdict |
| `css.mjs`, `css-controls.mjs` | CSS scanner and its 14 controls |
| `tpl.mjs`, `tpl-compare2.mjs` | Template literal extraction and LCS alignment |
| `eslint-check.mjs` | Directive census, including what each one governs |
| `orphans2.mjs`, `bracecheck.mjs` | Accidental-deletion probes |
| `commit-verify.mjs` | Verifies a whole commit, parent to child |

Run order matters. Write the controls first and make them fail before trusting
a result. Mine did, twice.