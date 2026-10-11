# Code style

The house rules for source in this repo. The owner set these; they are here
because source comments are not, and a rule that only lives in someone's head is
a rule that gets broken by the next person.

## No comments in source

`.ts`, `.tsx` and `.css` files carry no comments. Not "fewer comments", none.

Code should read as the code it does. If a block needs explaining to be
understood, the fix is a rename, a smaller function, or a type, not a paragraph
above it. If a decision needs recording, it goes in a Markdown file and gets
linked from the commit that made it.

The knowledge these comments used to hold is not lost. It lives in:

| Doc | Holds |
| --- | --- |
| `CONTEXT.md` | Facts about the world, with a source and a confidence for each |
| `DECISIONS.md` | Choices made, why, and what it cost |
| `OPEN_QUESTIONS.md` | Things still unresolved, so they do not get quietly forgotten |
| `docs/ARCHITECTURE.md` | How the pieces fit together |
| `docs/FLOWS.md` | What each user-visible workflow actually does, step by step |

## No em dashes

Not in code, not in comments, not in Markdown, not in user-facing copy.

They are a tic. Most of them are an excuse to avoid a full stop. Write the
sentence again without one:

- `the entry treatment is unchanged, because the reading experience is the same
  thing` (not "...unchanged - because...")
- `The server refused: Required fields missing: Screenshot.`
- Two sentences. Or a colon. Or a real conjunction.

Same rule for the other filler dashes: `--` in prose, and ` - ` used as a
pause. Write the sentence properly instead.

## Write like a person

Prose in this repo is read by humans and it should sound like it was written by
one. Concretely, that means:

- Say the thing. Lead with the fact, not the framing.
- Vary sentence length. If every sentence is the same size the text reads as
  generated.
- Drop hedges the reader does not need. "It's worth noting that" carries nothing.
- No rule of three. No "clean, simple, and correct".
- No announcing what a section is about to do. Just do it.
- Prefer the plain word. `use` not `utilise`, `so` not `therefore`.
- Contractions are fine. They are what people write.

## Colours and components

- One palette, the GOV.UK one in `app/globals.css`. Do not introduce a new hue
  for a one-off; if something does not fit the palette, that is the finding.
- Anything recurring and non-trivial comes from a library. `components/ui` is
  shadcn; add to it rather than hand-rolling a badge, a dialog, or a popover.
  A hand-rolled one is a bug waiting for the a11y work someone else has to do.
- Body text, footer and page background must pass contrast against each other.
  If a surface changes, re-check all three.

## Before you commit

- `bunx tsc --noEmit`
- `bun run lint`
- `bun test --timeout 20000`
- `bun run build`

Run them once, after the work is done. Not after each edit.

Test timeout must be a CLI flag. `bunfig.toml`'s `[test] timeout` is ignored by
Bun 1.4.2, silently.
