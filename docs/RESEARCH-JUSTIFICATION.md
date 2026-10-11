# `Justification - Specific Technical Features`: what it is, and who has to write it

Research run 2026-10-05. Slack read-only, GitHub read-only, Airtable read-only. No
Slack message was sent, nothing in Airtable was written, no source file was
touched.

## Short answer

- **I could not read the guidelines.** Every route in, and the base gives us
  nothing on this field.
- **Four other programs build it, and three of the four derive it from something
  they already store.** So this is not inherently a hand-typed field.
- **Our own data does not support it today.** The reviewer's note on both
  ACCEPTED rows is a sixteen character placeholder. `ariApprovedHours` is null on
  both. The honest derivation does not exist yet, and that is a data problem, not
  a code problem.
- **It is an operational task with a small code change attached**, not a code
  change on its own.

---

## A. The guidelines

**I did not read them, and I am not going to reconstruct the wording.**

What I tried, all from this machine, 2026-10-05:

| Route | Result |
| --- | --- |
| `webfetch` on `https://hackclub.gitbook.io/ysws-project-submission-guidelines` | Redirects to a Hack Club Auth email login wall |
| `webfetch` on `.../justification-fields.md` | HTTP 401 |
| `webfetch` on `.../required-submission-fields.md` | HTTP 401 |
| `agent-browser` (named session `just-3fa1e76403a3`), plain page | `Authentication missing to access this content` |
| `agent-browser`, `.../llms.txt` and `.../llms-full.txt` | `Authentication missing to access this content` |
| `agent-browser`, `.../ysws-project-submission-guidelines?ask=Is+Specific+Technical+Features+required` | `Authentication missing to access this content` |
| `agent-browser webmcp list` | No WebMCP tools registered on the page |
| Wayback Machine availability API | No archived snapshot |
| `docs.hackclub.com/handbook/quality-and-integrity/override-hours-spent-justification` (and `.md`, and `llms.txt`) | Auth login wall, HTTP 200 with a login form |

The `getPage` tool that unlocked these documents earlier in this run is not
available to me now. The browser was closed.

So: **the passages quoted in `CONTEXT.md` R2, R14, R15 and R17 remain an earlier
read by someone else, and I have not verified any of them.** `docs/HOURS-POLICY.md`
and `docs/RESEARCH-UNIFIED.md` already say this. It still needs saying once more,
because the specific claim under test here is exactly the kind that reads as
verified after it has been copied three times.

### Does R17 imply anything about which individual fields are mandatory?

No. R17 tells a smaller YSWS which branch to take (leave the combined field
empty, let the formula combine the individual ones). It is a routing rule. It
says nothing about how many individual fields have to be filled, and it is
silent on `Specific Technical Features` in particular. The "Always required"
marking in `docs/RESEARCH-YSWS.md` §6c comes from a Justification Fields table in
the guidelines, and I could not re-read that table. Treat it as an earlier read.

### What our own Airtable base does say

This I did read today, from the metadata endpoint. Three things are worth
recording, because two of them contradict what we had assumed.

**1. The column has no description.** Of the seven `Justification - ...` fields,
only two carry an Airtable description: `Hackatime Project Name(s) + Date
Range(s)` and `Submitter Hackatime ID`. `Specific Technical Features`,
`Lapse Links, comma-separated`, `Deflation Justification`,
`Alternate Tracking Method` and `Additional Justification` are bare
`multilineText` with nothing on them. The base itself says nothing about this
field. Any claim about what belongs in it comes from the guidelines, not from
HQ's column setup.

**2. Three fields are unguarded in the formula, not one.** `docs/RESEARCH-UNIFIED.md`
and `docs/HOURS-POLICY.md` both say this one field "is the one field that is not
guarded by an `IF`". That is wrong. The formula is:

```
IF({Optional - Override Hours Spent Justification},
   {Optional - Override Hours Spent Justification},
   CONCATENATE(
     "[HACKATIME]\nHackatime ID: ", {fld8C1uP8bpufD4dL},
     "\nHackatime Projects: ", {fldVTkr4ylaRHhAbM},
     IF({fldmaYAknDKJhhhyL}, "\nLapse Links: " & {fldmaYAknDKJhhhyL}, ""),
     "\n\n[SPECIFIC TECHNICAL FEATURES]\n", {fld3LGQohZ8qGyUb6},
     IF({fldlXlPTK5RNZMX5t}, "\n\n[DEFLATION JUSTIFICATION]\n " & {fldlXlPTK5RNZMX5t}, ""),
     IF({fldFSi3FDNq9Vza8k}, "\n\n[ALTERNATE TRACKING METHOD]\n" & {fldFSi3FDNq9Vza8k}, ""),
     IF({fldvKo2ax0Chd0MSa}, "\n\n[ADDITIONAL JUSTIFICATION]\n" & {fldvKo2ax0Chd0MSa}, "")
   ))
```

`fld8C1uP8bpufD4dL` (Submitter Hackatime ID), `fldVTkr4ylaRHhAbM` (Hackatime
Project Names) and `fld3LGQohZ8qGyUb6` (Specific Technical Features) are all bare
concatenations. The other four are wrapped. The practical difference is nil for
us, because `pushFinalSubmission` refuses any submission without a Hackatime
source UID and at least one source project, so the two Hackatime lines are never
empty in practice. Only this one can render as a dangling heading, so the
conclusion in `docs/HOURS-POLICY.md` still holds. The mechanism description is
what was wrong.

**3. Our three column names are exactly right.** The `unclear` caveat at the end
of `docs/RESEARCH-YSWS.md` §6c is resolved. The base names are:

```
Justification - Hackatime Project Name(s) + Date Range(s)
Justification - Submitter Hackatime ID
Justification - Lapse Links, comma-separated
Justification - Specific Technical Features
Justification - Deflation Justification
Justification - Alternate Tracking Method
Justification - Additional Justification
```

`hackclub/playground` independently confirms these are the component's names:
its `app/services/airtable_fields.rb` header comment reads "Field names are the
YSWS Project Submissions component's, read from the base on 2026-09-23."

**One real finding while I was in there.** The base's own description for the
Hackatime field gives a format, and we do not match it:

> For hackatime-project tracked from 7/20/2026 to 7/22/2026 and
> hackatime-project-2 tracked from 7/21/2026 to 7/23/2026, write as:
> hackatime-project 7/20/2026-7/22/2026, hackatime-project-2 7/21/2026-7/23/2026

`lib/unified.ts:409-414` writes `"<names joined by comma> (tracking since
<one date>)"`. On our record that reads `ara, arcane.fallout, button (tracking
since 2026-09-01)`: three projects, one date, no per-project range. Per-project
ranges are also what three other programs emit (`hackclub/3am-ysws` joins
`{approvedMinutes}` per project, `hackclub/playground` emits
`"#{name} (#{hours})"` per project plus a separate date range, and
`hackclub/breadboard` prints per-session editor totals). Spot-check #15 is
"Required evidence cannot be located using the information provided", and
per-project ranges are what makes a Hackatime claim locatable. This is a separate
task from the one I was given, but it is the same table and the same push, so it
belongs on the list.

---

## B. What other programs actually put in it

Four implementations, all fetched from public repos and read in full today.

### Example 1: `hackclub/playground` writes the reviewer's own judgement

`app/services/airtable_fields.rb`, one line in the field hash:

```ruby
"Justification - Specific Technical Features" => s.review_judgement,
```

`s.review_judgement` is a required free-text column. `app/models/ship.rb` raises
on a blank one:

```ruby
def approve_review!(by:, seconds:, judgement:, feedback:)
  raise ArgumentError, "the reviewer writes a judgement" if judgement.blank?
```

The review form labels it (`app/views/admin/ships/show.html.erb`):

> your judgement — *internal. goes into the justification. the numbers are written
> for you.*

So: the reviewer's prose, typed at review time, in a box whose hint tells them it
goes straight into this field. Playground also fills the override field
separately (`"Optional - Override Hours Spent Justification" => just.to_s`), which
means the formula takes the override branch and this column never renders. They
write both.

### Example 2: `hackclub/3am-ysws` derives it from two stored strings

`lib/ysws/fields.ts`, in `hoursJustification`:

```ts
section("SPECIFIC TECHNICAL FEATURES", [row.description, row.noteToMaker]),
```

The project's own description, then the reviewer's note to the maker, joined as
one block. Both are already columns on their approved-project row
(`lib/ysws/submissions.ts` selects `description: project.description` and
`noteToMaker: project.noteToMaker`). No new prose is invented. The section is
skipped when both are blank, because `section()` returns `null` on an empty body.

This is the closest precedent to what the owner asked for. It is also the one
program here that does not take the override branch, so its `[SPECIFIC TECHNICAL
FEATURES]` block is what actually reaches Unified.

### Example 3: `hackclub/forge` makes it a required box with a linter

Forge builds its own override field with a placeholder for it, and its review UI
requires it before approve is possible
(`app/javascript/components/admin/review/DecisionPanel.tsx`):

> **Specific technical features** *(required to approve)*
>
> Concrete implementation work only, e.g. "custom ESP32 PCB with USB-C charging,
> CAD case in Fusion, PID motor firmware". Not just languages or "cool project".

`app/lib/justification_lint.rb` runs static checks on it before submit and blocks
approve. The rules, with the real fine wording Forge attributes each to:

- blank: *"needs hackatime project name and specific technical features"*
- under 40 characters (`MIN_TECHNICAL_CHARS`): *"CAD paint brush holder is not a
  technical feature, it's the title of the project"*
- matching their `EMPTY_ASSERTIONS` list, which is the generic house list:
  `checks out`, `lgtm`, `looks good/solid`, `reasonable time`, `extremely
  detailed`, `not fraud`, `no reason`, `it is evident`, `the time is justified`

Forge's `ANATOMY` constant in `app/lib/justification_examples.rb` describes the
scope element as:

> **Scope** — The specific technical work that accounts for the hours. Features,
> not the project's title.

And the same file records that the bad examples were real:

```ruby
{ text: "This project is extremely detailed.",
  fine: "Demo link is not valid + justification is not sufficient for 215h, what
         does \"This project is extremely detailed\" mean?",
  fixed: "215h is claimed across 61 entries (Jan 6 - Apr 2). The scope supporting
          it: 4-layer PCB with USB-C PD negotiation, a custom BLE HID stack in
          Zephyr, and an aluminium enclosure modelled in Fusion with 9 revisions
          in the repo history. Timelapse covers 38h of the CAD work directly." }
```

That `fixed` example is the clearest statement of house style I found anywhere:
a comma-separated inventory of concrete implementation named as *the work that
accounts for the hours*, with numbers that tie it to the evidence. Not a
sentiment, not a summary of the maker's pitch.

### Example 4: `hackclub/breadboard` and `hackclub/fallout` skip it entirely

Both write only `Optional - Override Hours Spent Justification`, a composed
template, and neither writes any `Justification - ...` field.
`breadboard/src/lib/ysws/unified.ts` has no occurrence of `Justification -` in
its field set; `fallout/app/models/ship.rb` sets the override from
`JustificationRenderer.render(self)` and nothing else. `fallout`'s template
(`config/justification_template.txt`) ends with a reviewer-owned slot:

> The final reviewer was asked to justify why this ship meets the standards of
> the Unified DB:
>
> {INTERNAL_NOTES|"(no notes)"}

So the two largest programs we can read both take the override branch that R17
describes as the *other* branch. If `Optional - Override Hours Spent
Justification` is populated, the formula never looks at the individual fields at
all, which is presumably why nobody noticed this one.

### House style, summarised

| Question | Answer, with a source |
| --- | --- |
| Sentence, list, or inventory? | Inventory, comma separated, inside prose. Forge's example, 3AM's two-line block. |
| How long? | Forge floors it at 40 characters and blocks below that. Its own worked examples run 200 to 400. |
| Whose words? | The reviewer's, in every implementation. Playground calls it "your judgement". Forge blocks approve without it. 3AM composes it from the reviewer's `noteToMaker`. |
| Content? | Concrete implementation named as the thing that accounts for the hours. Forge's fine: a project's title is not a technical feature. Not a language list, not a summary of the description. |
| Reused? | Three programs fill the override field as well, so this column renders as dead weight on their rows. Only 3AM and Playground rely on it. |

### Slack, second hand

Read-only, no one asked anything. Two useful shapes:

santi (`U08PD2ZB3DL`) posted the skeleton a program pushes to Airtable with,
`#meta` ts `1784337817.781579`, verbatim:

```
[REVIEWER JUSTIFICATION]
blah blah

[HACKATIME]
User Hackatime ID: X
Raw Hackatime hours (BEFORE reviewer deflation): X

[JOURNAL HOURS]
Raw journal hours claimed (BEFORE reviewer deflation): X
Approved journal hours (AFTER reviewer deflation): X

[REVIEWED BY]
X

[LINKS]
Project page:
Journals:
Admin review:
```

Note there is no `SPECIFIC TECHNICAL FEATURES` heading in it. That post is from
2026-07-18 and describes a program's own convention, not the component.

akira yamanashi (`U0A06EPFV45`), who does Aria spot checks, walks through his
pass on a Unified record in `#aria`, ts `1788525437.616039` and
`1788525443.965549`:

> i lwk just check "age check ok", then listen to the strudel, check that the
> playable url is ok, then scroll down and check the screenshot
>
> then write stuff in "specific technical features"
>
> then check lapse, then write lapse reasoning
>
> then approve/hold/reject!!

That is a spot-checker naming the order he reads the field in, and it puts this
column ahead of the Lapse reasoning. He checks it. Nothing here tells us what
passes it.

Two more, both about the quality bar rather than the field:

- sahil, `#meta` ts `1790474368.314509`: "baseline fully AI-generated
  justifications are better than the median reviewer". In a thread about Macondo's
  review times, not about this field.
- fsh (`U07EB2Y76DP`), `#stardance-help` ts `1790555869.012729`, telling a maker
  their T1 review was "not specific enough" and "you need to write about the
  project or the features". T1 is a ship check, not this column.

akira yamanashi's rejection-reason dump in `#lounge` ts `1787346809.170559` lists
two verdicts that name the field directly:

> * The reviewer justification does not contain all required elements, or is
>   insufficient to justify the claimed hours.
> * Your reviewer justification for hours is vague or generic (e.g. lacks specific
>   technical features, links, or evidence).

That is the closest thing to spot-check #14 in the field's own name that I could
find today. It was reached through Slack search and read as returned, not through
`slack_read_thread`.

---

## C. What we could honestly derive

### What the model holds

`prisma/schema.prisma`, `Submission` (419-476) and `Project` (492-528), plus
`JournalEntry` (552-572). I read both ACCEPTED rows and their projects and
journals today, read-only.

| Candidate | Present? | Usable as this field? |
| --- | --- | --- |
| `Submission.description` | yes | Partly. It is the maker's own words about the project, and it is already the `Description` column in Unified. Repeating it under a heading called *Specific Technical Features* is what Forge got fined for. |
| `Submission.reviewReason` | yes | **No, not as it stands.** It is the Ari `note_to_maker`. On both ACCEPTED rows it is the 16 character string `Approved by Ari.` There is nothing in it. |
| `Submission.noteForReviewer` | null on every row | Maker-to-reviewer note. Never filled here. |
| `Submission.ariApprovedHours` | **null on both** | An hours number, not features. Nothing to do with this field even when present. |
| `Submission.hackatimeHours` | 0.03 and 0.15 | Our snapshot, already going into a different field. |
| `hackatimeSourceProjects` + `hackatimeSourceStartDate` | yes, 3 projects, 2026-09-01 | Already in `Justification - Hackatime Project Name(s) + Date Range(s)`. |
| `JournalEntry.title` / `.content` | 6 entries | **This is the real candidate.** It is the maker's own build journal. In this database the content is 26 to 30 characters of keyboard mashing, because both projects are test projects. In a live program it is prose about what was built that day. |
| `lapseEvidence` | populated on all 6 | Already going into `Justification - Lapse Links`. |
| `Project.aiDeclaration` | set on both | The maker's AI-use declaration. Belongs in `Additional Justification` if anywhere. |
| `Project.thumbnailUrl` | present | Screenshot, already written. |

### Blunt answer

**Ari's review data cannot honestly fill this field today, and the owner's
instruction cannot be carried out as stated.** Three separate reasons, any one of
which is enough:

1. **`ariApprovedHours` is null on both ACCEPTED rows.** There is no reviewer
   figure recorded at all.
2. **`reviewReason` is a placeholder.** `Approved by Ari.` on both. Sixteen
   characters with no project-specific content in it. Ari did not send a
   substantive `note_to_maker`, or our webhook did not persist one.
3. **Ari's `note_to_maker` is the wrong field even when it is populated.** It is
   prose addressed to the maker about their project. This column is an internal
   record for a stranger auditing the hours. Forge's linter blocks
   builder-addressed text (`great job`, `keep it up`, `congrat`) precisely
   because several fines called it out. Playground ships the same thing twice,
   under two names, for two audiences. Putting the maker note here would be right
   only if it were also the reviewer's technical assessment, which it is not
   designed to be.

What the data *can* honestly produce today is nothing better than
`Justification - Specific Technical Features: <the project description>`, which
is the shape 3AM uses when it has no note, and which Forge's own fine says is
insufficient on its own ("This project is extremely detailed" drew
"justification is not sufficient for 215h").

There is one honest near-term derivation worth naming, and it is not the one
asked for. Our `JournalEntry` rows are the maker's own account of the build. A
concatenation of a handful of them, trimmed, would be the maker's words about
concrete technical work, which is closer to the house style than the description
is. It would still be the maker describing their own work, not a reviewer
assessing it, and every example above puts a reviewer on that line. Treat it as a
floor, not an answer.

---

## Recommendation

**Operational task first, small code change second, and do not do the code change
until the operational half exists.** In order:

1. **Find out why Ari is sending nothing.** `reviewReason` on both ACCEPTED rows
   is a placeholder and `ariApprovedHours` is null on both. Whether that is a
   webhook parsing gap or Ari genuinely approving without a note is a question
   for `#hq-ari`. Until it is answered, any derivation is built on sand. This is
   the actual blocker and it is not in `docs/HOURS-POLICY.md`.

2. **Give a reviewer somewhere to write it.** Every real implementation has a
   reviewer's free-text judgement that ends up here: Playground's
   `review_judgement`, Forge's required textarea, Horizons' `reviewerAnalysis`,
   3AM's `noteToMaker`. We have no equivalent. Ari's review panel is not ours, so
   the practical options are a reviewer note on our side that we forward, or
   asking Ari to expose the assessment it already has. Ask before building.

3. **Only then write the code.** `buildUnifiedFields` gains one optional input,
   threaded from `pushFinalSubmission` the way `hackatimeProjects` and
   `lapseLinks` already are, guarded with `if (!isBlank(...))` like every other
   optional field. It is about ten lines and it mirrors four other programs. It
   should refuse to push, not invent prose, when the value is absent, in the
   spirit of R1. If the value is genuinely optional and a blank renders badly,
   that is an argument for the override branch instead, which four of the six
   programs we read take anyway.

4. **The existing record is a test record and should not be released.** Its
   `Description` is 37 characters of keyboard mashing, `Code URL` and `Playable
   URL` are the same repository, `Screenshot` is empty and `GitHub Username` is
   empty. Filling this field does not make it worth submitting.
   `docs/RESEARCH-UNIFIED.md` says this already. Nothing here changes it.

5. **Separately, fix the Hackatime field format.** Per-project date ranges, per
   the base's own field description and three other programs' output. Same table,
   same push, same spot-check family.

## Confidence

| Claim | Level |
| --- | --- |
| The base's seven column names, the three unguarded formula inputs, the Hackatime field's format description | confirmed, read from the metadata endpoint today |
| Our record's field values, including the absent `Specific Technical Features` and the rendered combined justification | confirmed, read today |
| Playground, 3AM, Forge, Breadboard and Fallout each build this field (or skip it) as described | confirmed, source read in full today |
| `reviewReason` on both ACCEPTED rows is a 16 character placeholder, `ariApprovedHours` is null on both | confirmed, read today |
| Spot-check #14 hits this field and cannot be fixed after submission | earlier read, in `docs/RESEARCH-YSWS.md` §6c. Not re-verified |
| The guidelines mark it "Always required" | earlier read, same place. Not re-verified |
| Ari's `note_to_maker` is prose for the maker rather than an internal assessment | likely. From Forge's linter, Playground's two-field split, and the field name |

## What I could not do

- Read the guidelines, in any form, from any route. Listed above.
- Find a real populated value for this column in the wild. The public Unified
  mirror at `ships.hackclub.com` does not carry it, and
  `api2.hackclub.com`'s public read on `Unified YSWS Projects DB / Approved
  Projects` returns `Override Hours Spent Justification` as an unavailable field
  even when named explicitly in `select`. Every example in section B is from
  source code, not from a live record. I have not seen one.
- Read Airtable automation definitions. The REST metadata API does not expose
  them, so whether the automation prechecks required fields is still unknown.

## Sources

**Slack, read-only, 2026-10-05.** `#meta` (`C0188CY57PZ`) ts `1784337817.781579`,
`1784336602.129209` and its 91 replies (read in full), `1784337764.154379`,
`1790474368.314509`. `#hq` (`C0C78SG9L`) ts `1780546311.583329` and its replies.
`#aria` (`C0BKPS1HUPR`) ts `1788524956.585669`, `1788525437.616039`,
`1788525443.965549`. `#lounge` (`C0266FRGV`) ts `1787346809.170559` and
`1787412624.172729`. `#hq-engineering` (`C05SVRTCDGV`) ts `1791060796.406569`.
`#stardance-help` (`C0AP0NMSP3P`) ts `1790555869.012729`. `#ask-the-ysws-orgs`
(`C0A4GF56ZRD`) ts `1787839682.735899`, `1791109837.880869`. Threads read in
full are marked in the text; the rest came through search and are quoted as
search returned them.

**GitHub, read-only.** `hackclub/playground` `app/services/airtable_fields.rb`,
`app/services/justification.rb`, `app/models/ship.rb`,
`app/views/admin/ships/show.html.erb`, `test/integration/admin_ship_review_test.rb`,
`db/seeds.rb`. `hackclub/3am-ysws` `lib/ysws/{fields,client,submissions,validate}.ts`.
`hackclub/forge` `app/lib/{justification_examples,justification_lint,justification_template}.rb`,
`app/services/unified_db_service.rb`,
`app/javascript/components/admin/review/{DecisionPanel,JustificationGuide}.tsx`,
`app/javascript/lib/justificationPreview.ts`. `hackclub/fallout`
`config/justification_template.txt`, `app/services/justification_renderer.rb`,
`app/models/ship.rb`. `hackclub/breadboard` `src/lib/ysws/{unified,justificationTemplate}.ts`.
`hackclub/horizons` `SHIP_JUSTIFCATION.md`, `airtable/SCHEMA.md`,
`docs/airtable-sync.md`,
`admin/src/routes/(app)/review/components/JustificationBuilder.svelte`,
`backend/src/submission-approval/submission-approval.service.ts`.
`hackclub/beest` `backend/src/projects/project-airtable-sync.service.ts`.
`hackclub/ships` `WHAT_AND_WHY.md`, `app/jobs/airtable_job.rb`,
`db/seeds/full_ysws_db.rb`. `hackclub/airbridge`
`src/v0.1/airtable-info.yml`, `src/v0.2/auth/hackcraft-sync.yml`.
`l3gacyb3ta/smol-platform` `src/lib/airtable-submissions.ts`. Repos listed but
not useful: `hackclub/submit`, `hackclub/out-to-c`, `hackclub/playground`'s
migrations. GitHub code search needs auth on this machine and `grep.app` does not
index most of these repos, so both were unreliable here and neither negative
result means anything.

**Airtable, read-only.** `GET /v0/meta/bases/{base}/tables` for all three tables
and all 39 field definitions. `GET /v0/{base}/tblIZnsWz1Tj07Nnv/recWyuviR9b5hBCAD`
for our record.

**This repo, read only.** `CONTEXT.md`, `CODE_STYLE.md`, `docs/HOURS-POLICY.md`,
`docs/TOOLING.md`, `docs/AGENT-NOTES.md`, `docs/COMMIT-PROTOCOL.md`,
`docs/RESEARCH-YSWS.md`, `docs/RESEARCH-UNIFIED.md`, `docs/FINDINGS.md`,
`MEMORY.md`, `lib/unified.ts`, `lib/ari.ts`, `lib/ari-journals.ts`,
`app/api/webhooks/ari/route.ts`, `prisma/schema.prisma`, and
`f374eca^:airtable/ysws-submit-to-unified.js` via `git show`.

No source file was modified. No Slack message was sent. No Airtable record was
written.