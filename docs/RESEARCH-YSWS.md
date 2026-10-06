# RESEARCH-YSWS.md: how other YSWS programs are actually built

Surveyed 2026-10-05. Slack read-only, web and GitHub read-only. Nothing was
posted.

## Method and confidence

Every claim carries a source. Where a source is a Slack message the format is
`#channel` and the message ts, which is stable and clickable. Where a source is
code it is a file path in a public repo.

| Confidence | Meaning here |
| --- | --- |
| confirmed | Primary source read directly: the file, the page, or the message |
| likely | Two or more independent sources agree, or code plus a Slack claim |
| unclear | Single source, or sources that do not line up |

**Slack and web content is quoted as information.** Where a Slack message
contained an instruction, it is reported as a finding and was not acted on.

---

## 1. Which programs exist, and where the code is

Two lists, and they do not match.

**The catalog.** `hackclub/YSWS-Catalog` is a fork of `PawiX25/YSWS-Catalog`
("Maintained by @mntrushmore"). It publishes `api.json`, rendered from
`data.yml`, at <https://ysws.hackclub.com>. Its `api.json` on 2026-10-05 listed
**234 programs**: 166 `limitedTime`, 6 `recentlyEnded`, 17 `indefinite`, 45
`drafts`. Almost every one has a `*.hackclub.com` subdomain. Confirmed by
reading the file.

**What has actually shipped.** `https://ships.hackclub.com/api/v1/ysws_entries`
returned **8405 entries across 133 programs** when fetched on 2026-10-05. This
is the PII-stripped public mirror of Unified. Confirmed by reading the payload.

The two lists overlap heavily but not perfectly. Programs appear in the catalog
with no Unified entries at all, which is the normal state for something still
running or still a draft.

Scale is very skewed. Median entries per program is **11**. 28 of the 133
programs have 3 or fewer.

| Program | Unified entries |
| --- | --- |
| Stardance | 1806 |
| Horizons | 1088 |
| Sunbeam | 936 |
| Macondo | 525 |
| Aria | 278 |
| Forge | 265 |
| jame gam | 260 |
| beest | 196 |

Where the code lives:

- **168 entries** (2.1%) point at a repo under the `hackclub` GitHub org. The
  other **7862 (97.9%)** point at a personal account. So "the code is on GitHub
  and public" is normal. "The code is in the hackclub org" is not.
- The `hackclub` org holds at least 200 YSWS-tagged repos. `topic:ysws` returns
  30, of which `hackclub/embassy` is one.
- 26 distinct `hackclub/*` repos are referenced from Unified entries. The
  biggest are `bakebuild` (81), `fusering` (27), `sprig` (26).

### Embassy specifically

**`embassy` has zero entries in the public Unified mirror.** Searched all 8405
entries for a `ysws` value matching `embas`: no match. Confirmed.

Two earlier programs by the same owner are also absent. `WHOAMI`, the program
`cloud` pitched in `#ysws-drafts︇` ts `1788801608.095819` and again at
`1789216946.604819`, does not appear under any `ysws` value. Neither does
Embassy, and neither appears in the catalog `api.json` at all.

Stated plainly: **the program has no revenue yet, because nothing it built is in
Unified.** This is the single most important fact in this document. Everything
else is secondary.

---

## 2. How they push to Unified

This is the question that matters most, and the answer is that the documented
path is the one Embassy already uses. There is more detail below.

### 2a. The documented mechanism: a button in your own Airtable

The published guideline is explicit. Fetched directly from
<https://hackclub.gitbook.io/ysws-project-submission-guidelines> on 2026-10-05
(the docs are GitBook; append `.md` to any page URL for markdown, and
`?ask=<question>` returns a grounded answer).

The `YSWS Project Submission` table is the program's own Airtable table. The
documentation's own answer to "does the program write the fields itself or does
an automation":

> It's a handoff by program automation, using fields the program's reviewers fill
> in. The program doesn't need to manually write records into the Unified YSWS
> database.
> * Reviewers complete the required submission and approval fields in their
>   program's Airtable, including approved hours and supporting justification.
> * The program triggers **"Automation - Submit to Unified YSWS"**. The
>   automation transfers the record; for smaller programs, it also combines the
>   justification fields into the Unified Database's justification field.

And on resubmission, from the Spot-Checks page:

> **"Needs Changes" projects can be resubmitted** to the Unified Database
> (becoming eligible for payout again) by making the necessary changes and then
> clicking the "Automation - Submit to Unified YSWS" again in your program
> Airtable.

So the trigger is a **button in Airtable**, not a script. Confirmed.

### 2b. Slack corroborates the button, from two people independently

`#hq`, thread `1785261679.969649`, "is there any staging unified airtable". A
different program, kavyansh., was trying to find the mechanism and could not.

- Kavyansh (ts `1785271128.706049`): "our poc does not know about any upload to
  unified script". He had only been given a PAT (ts `1785398937.733949`).
- felix (ts `1785268281.975219`): "There is none". On staging: "Just test in
  prod" (ts `1785268302.694239`).
- felix (ts `1785269435.329229`), asked what the script does: "Upload to
  unified". So a script of that name exists somewhere in the gap-year manual.
- felix (ts `1785271261.342579`): "otherwise they can get it from lfd or the
  template". felix (ts `1785271270.715299`): "This typa stuff should be in the
  manual". kavyansh. (ts `1785271292.190649`): "unless if it's gappie only".
  felix (ts `1785271295.880719`): "it is".
  **There is a gap-year-only manual that documents this. We do not have it.**
- Aarav J (ts `1785385612.561969`): **"You shouldn't need a script to upload
  projects to unified."** Then, with a screenshot (ts `1785385636.119689`):
  **"There's a fancy button here."**
- felix (ts `1785398903.400409`): "That button triggers the automation".
  Aarav J (ts `1785398920.006729`): "Indeed".

Two people, one of them felix, independently describe a button that triggers an
Airtable automation. `confirmed`.

**Two positions on whether a script is needed, and they disagree:**

- felix's position, `#hq` ts `1785268352.071699` and `1785268502.358489`: get
  the new script from your POC, "like the one that supports editing". Scripts are
  a thing.
- Aarav J's position, `#hq` ts `1785385612.561969`: "You shouldn't need a script".

Both are describing the same program from opposite ends, and neither had seen the
other's evidence. The published guideline settles it in Aarav J's favour for the
normal path. felix's scripts exist for the editing case, which is a different
thing. **Unresolved which one applies to a program on Embassy's path.**

### 2c. Three distinct mechanisms exist in the wild

| Mechanism | Who | Evidence |
| --- | --- | --- |
| Airtable button + automation | Documented path. Aarav J, felix, the guidelines | `#hq` ts `1785385612.561969`, `1785398903.400409`; Spot-Checks page |
| Airtable script, "Upload to unified" | gap-year manual, distributed by the POC | `#hq` ts `1785269435.329229`, `1785271261.342579` |
| An HQ bridge server | 3AM, in code | `hackclub/3am-ysws/lib/ysws/config.ts` |

### 2d. The bridge server exists and is live

`bridge.hackclub.com` resolves and serves. Verified from this machine:

```
POST https://bridge.hackclub.com/v1/unified-submissions/upsert
-> 401 {"message":"Missing or invalid bearer token","error":"Unauthorized","statusCode":401}
```

`confirmed`, as a fact about the endpoint. It is not readable and I did not try to
authenticate.

`hackclub/3am-ysws` is the only program I found that uses it. From
`.env.example`:

```
YSWS_PROGRAM_ID=
YSWS_BRIDGE_URL=https://bridge.hackclub.com/v1/unified-submissions/upsert
YSWS_BRIDGE_SECRET=
YSWS_OUTBOX_TABLE_ID=tblGpstw5PJgVnqLt
```

`lib/ysws/client.ts` POSTs a JSON payload with a bearer token and waits for a
writeback. It keeps an **outbox** row in its own Airtable base and reads back
`Automation - YSWS Record ID`, `Automation - Error` and
`Automation - First Submitted At`, which means the bridge writes into the
program's Airtable as well as into Unified. `confirmed` by reading the code.

**This is the bridge server that `CONTEXT.md` §0 says we cannot audit.** It is at
a known URL, with a known request shape, and at least one other program uses it.
Our repo has no reference to it.

Caveat: nobody will discuss it. Emma (in `#stardance` ts `1788269530.339689`):
"cause its probably the whole like platform thats under nda". A request for the
API docs in the same channel (ts `1788269401.796159`) went unanswered. Emma's
guess, `unclear`, but nobody corrected it.

### 2e. Airbridge: a third path, and the one programs use for reads

`hackclub/airbridge` is "The link that ties Hack Club's information together",
35 stars. `api2.hackclub.com` now redirects to `airbridge.hackclub.com`. It
proxies Airtable bases over HTTP with scoped auth files, and supports PATCH with
`fieldsToMergeOn` for upserts.

**Reads are public. Verified from this machine:**

```
GET https://api2.hackclub.com/v0.1/Unified YSWS Projects DB/Approved Projects?select={"maxRecords":1}
-> 200, real records
```

The public field list on that table is exactly: `Approved At`, `Archive - Code
URL`, `Archive - Live URL`, `Code URL`, `Country`, `Description`,
`Hours Spent`, `Playable URL`, `Record ID`, `Repo - Star Count`, `Screenshot`,
`YSWS–Name`. **No PII.** `confirmed`. Note the column is `YSWS–Name` with an
en dash, which is why a naive field name fails.

Unified is **not** in Airbridge's `public.yml` auth file, so writes need an auth
file and a staff-issued key. felix uses the read side for duplicate checking
(`#hq-engineering` ts `1789845737.849239`):

```js
if (
 (
  await fetch(
   `https://api2.hackclub.com/v0.1/Unified YSWS Projects DB/Approved Projects?select={"maxRecords":1,"filterByFormula":"LOWER({Code URL})=LOWER('${code}')","fields":[]}`,
  ).then(r => r.json())
 ).length
)
```

with a Hackatime trust-factor gate above it. felix (ts `1789845770.342149`): "The
airbridge formulas should be faster". `confirmed`.

Alex Radu used `ships.hackclub.com/docs` for the same job and it worked:
`#hq-engineering` ts `1789844565.675909` asks how to stop double dipping without
Unified access, Rowan points at the docs (ts `1789844615.663629`), and Alex
reports at ts `1789845139.729279` "yay it worked it flagged 2 ppl".

**Both known duplicate-check techniques are HTTP GETs against a public endpoint.**
Neither needs a bridge, a script, or an HQ contact.

### 2f. Do programs fill in the hours fields themselves? Yes

This was the specific question. The answer is unambiguous, and it is yes.

From the Override Hours Spent page:

> The **Override Hours Spent** field records the number of hours being approved
> for this project. Once the project is entered into the YSWS unified database,
> the project author is responsible for ensuring that this number accurately
> reflects the actual work invested in the project.

`confirmed`, verbatim.

Three programs do it in code, and they do it the same way.

**3AM** (`hackclub/3am-ysws/lib/ysws/fields.ts`) builds the field set itself:

```ts
"Override Hours Spent": grantHours(row),
"Override Hours Spent Justification": hoursJustification(row),
```

where `grantHours` is the reviewer's approved or overridden minutes converted to
hours, not our tracked total. Its `hoursJustification` composes a structured
multi-section string with `[HACKATIME]`, `[SPECIFIC TECHNICAL FEATURES]`,
`[DEFLATION JUSTIFICATION]` and `[ADDITIONAL JUSTIFICATION]` blocks.

**Fallout** (`hackclub/fallout/config/justification_template.txt`) has a
templating engine for the justification, with a documented variable glossary:
`{LOGGED_HOURS}`, `{APPROVED_HOURS}`, `{INTERNAL_HOURS}`, `{TOTAL_DEFLATION}`
("designed to slot into '<value> deflation was applied'"). Sam Liu pointed a
reviewer straight at it, `#fallout-review` ts `1777928933.000689`: "yes, as
required by the unified", and again at ts `1777929010.872379`. `confirmed`.

**Embassy writes neither.** `lib/unified.ts` writes only three `Justification - `
fields, at lines 410, 416 and 419: Hackatime project names and date range,
Submitter Hackatime ID, Lapse links. It does not write
`Override Hours Spent` at all, and it does not write the combined justification.

**On the combined field, Embassy is right and 3AM is not.** The guideline splits
the two cases explicitly:

> ### For Smaller YSWS Using the Airtable Directly
>
> Fill out the Justification Fields in the Airtable that are applicable to your
> submission, that's all you need for your justification. **Don't put anything in
> the Optional - Override Hours Spent Justification field.** The automation will
> combine your fields into the justification field in the Unified Database.
>
> ### For Larger YSWS with Custom Review Flows
>
> You can fill out the Justification Fields one-by-one, but it's probably easier
> to put your filled-out custom template in Optional - Override Hours Spent
> Justification, which **overrides** the individual fields.

3AM takes the second branch. Embassy takes the first. `CONTEXT.md` R17 already
records the first branch as the guideline text, and this confirms it. Embassy's
behaviour is correct.

---

## 3. What their submission UI looks like

**A full app is unusual. The normal shape is a static landing page plus a form.**

I opened three live program sites and snapshotted them.

- `snowglobe.hackclub.com`: HOME / ABOUT / FAQ / LOG IN, a hackclub.com email
  textbox, a wall of project cards, and a list of past events. No app chrome at
  all on the public side.
- `3am.hackclub.com`: how it works / faq / sign in / terms / privacy /
  **fulfillment bounty**.
- `beest.hackclub.com`: a wall of fame, an email sign-up box, and a footer with
  hackatime, github, **fulfillment bounty**.

The `fulfillment bounty` link appears on 3AM and beest. It is the shared HQ
queue for physical fulfilment, and it is what `wam` was filling in when
Aashvik Goel went unpaid for a month (`#hq` ts `1787878720.688149`, cloud at ts
`1787900166.163089`).

What backs those pages, in the `hackclub` org:

| Repo | Language | What it is |
| --- | --- | --- |
| `hackclub/beest` | NestJS 11 + TypeORM + Postgres backend, SvelteKit 2 frontend | Full YSWS platform. Its own README: "sign in, create and share projects, recieve feedback and earn prizes through the shop" |
| `hackclub/3am-ysws` | Next.js + Drizzle + Postgres | Full platform: `lib/ari`, `lib/review`, `lib/beans`, `lib/rewards`, `lib/ysws`, `scripts/seed-shop.ts` |
| `hackclub/blueprint` | Rails, Inertia + React 19, Tailwind 4, Kamal | "Teenager? Get your hardware projects funded. This is the platform, on Rails!" |
| `hackclub/playground` | Rails | "ship a desktop pet, get merch. Site, dashboard, and admin." |
| `hackclub/out-to-c` | Rails | "The Ruby on Rails backend for Out to C" |
| `hackclub/sidekick` | Svelte | "Yet Another YSWS Review and Fulfillment Platform" |
| `hackclub/scraps` | Svelte | "you ship any project, we ship scraps that you can use to get prizes!" |
| `hackclub/podium` | Python | "open-source peer-judging platform for hackathons" |
| `hackclub/submit` | Rails | The shared identity check. "A lightweight Rails app... lets YSWS sites pre-fill forms with verified Identity Vault info" |
| `hackclub/auth` | Rails | Hack Club Auth / Identity Vault |

And the long tail is one-page sites. From the org listing: `swirl` HTML,
`darkroom` CSS, `vibes` HTML, `hacklet` HTML, `bento` HTML, `saycheese` HTML,
`Fix-Hack-Club` HTML, `ClubSite` HTML, `FrankenSite` HTML, `vending` HTML,
`printboard` HTML, `neon` Astro, `roulette` Astro, `penumbra` Astro. From
`topic:ysws`: `jimmydin7/auth-ysws` HTML, `SajagIN/unicorns-toppings` HTML,
`mannireis/solaris` HTML, `dheltea/fruity` Svelte, `waveband` JavaScript.

**Google Forms are gone.** `forms.hackclub.com` returns 404 today. It was used in
2024: Scooter Y posted a signup link at `forms.hackclub.com/t/4xsx4MYmgXus` in
`#lounge` ts `1732489239.265899`. `hackclub/fillout-hca-redirect` exists to give
Fillout an HCA sign-in button, so Fillout is the current form tool, not Google
Forms. `likely`.

**Airtable interfaces are the lightweight review path, and people recommend
them.** Anson Chung, who runs a YSWS, `#ask-the-ysws-orgs` ts `1791062161.142599`
and `1791062188.084169`:

> i use airtable for review
> you can create interfaces (not sure if it's a pro feature) and add two buttons:
> approve/return

**Smol is the counter-example, and it matters.** `smol.hackclub.com` is an HQ
meta-program run by Arcade at Hack Club, source at
`github.com/l3gacyb3ta/smol-platform` (TypeScript, Next.js, Airtable as the
datastore). Its own site says:

> Anyone in Hack Club can run a smol YSWS! Tell us the theme, the dates, and the
> reward, we at HQ will set up the Slack channel, the site, the repo, the
> **submission form**, and the finance account for you!

Its submission is a form, not an app. Its README lists the five provisioning
steps and marks two of them as fake:

> | Unified database + Fillout form | a timer | **Still simulated.** These
> report progress on a timer; nothing is actually created yet |

So HQ's own meta-program, two months old, has **not** built the Unified handoff.
That is worth knowing before treating any of this as solved.

`confirmed` for the quotes, which are in the rendered page and the repo.

### Smol's positioning, which is the closest thing to official guidance

> Each smol is scrappy and short, asks for one particular thing, and pays out a
> reward picked to match it, **no points, no generic shop**.

And the submission, in full:

> Make your thing. Submit a link, your code, and a screenshot before the run
> closes.

Three fields. Embassy collects considerably more.

---

## 4. Do they have a shop?

**Yes, shops are normal. But not all of them, and "normal" is doing work here.**

- Snowglobe pays in Snowflakes. A maker asked in `#snowglobe-help` ts
  `1791052296.649249` whether the laptop grant is "$100 for 400 snowflakes", with
  24 replies. Active currency with real prices.
- Beest's README says makers "earn prizes through the shop".
- 3AM has `lib/beans.ts`, `lib/items.ts`, `lib/rewards.ts`,
  `scripts/seed-shop.ts`, and an Airtable table literally named `Shop Data :D`
  with a `Coffee Beans ` column. Full currency implementation.
- Radiant, Waffles, Snowflakes, Radships tokens, Pixels in Pixl, Screws in
  WarBots, twigs in Trek. Currency names are per-program and whimsical.
- `Club Shop` is its own Unified program with 135 entries.
- **Counter-example: smol explicitly has no shop.** "no points, no generic shop".

Two structural points.

The shop is usually backed by the program spending its own budget. wam in `#hcb`
ts `1784644754.314419`: "ysws shops have 2 ways to spend the currency either buy
some grant or js order an item in the shop, which they'll fullfill on their own
like the macbook". So a shop has two payout paths, an HCB grant card and direct
fulfilment.

Fulfilment is the thing that actually breaks. Aashvik Goel, `#hq` ts
`1787878720.688149`: a program over a month late, no reply, "they didn't fulfill
anyones orders either", two programs named. Independent confirmation from
`#hq-engineering` that Airtable CDN screenshot links expire in about two hours
(`CONTEXT.md` records this from felix ts `1775935308.816419`).

**So embassy's shop is unremarkable. Its passport fulfilment path is the unusual
part**, and passport fulfilment is run by `passports@hackclub.com`, not by us
(`#ysws-drafts︇` ts `1789216946.604819`).

One design warning worth repeating from `#snowglobe-help`. Owl's burnout complaint
in `CONTEXT.md` R11 shows up in practice. Reading the top of that channel on
2026-10-05: "How do I ship my project, it won't let me upload a screenshot"
(ts `1791121947.422279`, 16 replies), "when are we gonna get to upload a picture?
I can't ship my weekend jam because of the bug" (ts `1791136507.667049`), and
"my project is still that it is pending review" (ts `1788128251.270199` family).
Nearly every thread is a participant blocked on submission. **A submission UI is
a support cost before it is a feature.**

---

## 5. What stack they are on

There is no house stack. There are three clusters and a long tail.

| Cluster | Stack | Who |
| --- | --- | --- |
| Rails | Rails + Inertia/React, Tailwind, Postgres, Active Storage on R2, Kamal | `blueprint`, `out-to-c`, `playground`, `submit`, `auth`, `hcb`, `stardance`, `hackatime`, `hackathons-backend` |
| Svelte / SvelteKit | SvelteKit 2 + Svelte 5, often with a NestJS or Rails backend | `beest`, `onekey`, `Anvil`, `Alchemize`, `resolution`, `horizons`, `sidekick`, `smelt`, `scrapbook`, `StickersV1`, `lore` |
| Next.js | Next.js + Drizzle or Prisma + Postgres | `3am-ysws`, `infill`, `stash`, `hack-hour`, `outpost`, `fallout`, `hackrail`, `ysws-id-verification`, `horus` |
| Everything else | Astro, Python, Go, Zig, GDScript, HTML | long tail |

Two starters exist and neither is official.

**`github.com/samdev-7/hc-rails-starter`** (Ruby, 8 stars, last pushed
2026-05-23). Anson Chung, `#ask-the-ysws-orgs` ts `1789091965.150559`: "quite a
few starts with github.com/samdev-7/hc-rails-starter". ts `1789092011.346339`:
"my recommendation is to go with rails, CRUD is exactly what you need for a YSWS
platform". Its README: "Heavily inspired by, with code used from, previous Hack
Club programs and services such as the Summer of Making, HCB, and Submit, as well
as 24c02/thirdrail." Features: HCA OAuth, Pundit RBAC, project CRUD, a ship
review workflow with frozen data snapshots and encrypted storage, PaperTrail
audit trails, Solid Queue, Rack::Attack, Active Storage on R2. `confirmed`.

**`github.com/EDRipper/ysws-template`** (TypeScript, 3 stars). "Whitelabel,
config-driven fork of hackclub/beest". Euan Ripper announced it in
`#ask-the-ysws-orgs` ts `1786135173.107699`, built in about two days by an
agent, and listed what it ships with:

> fine grained permission levels, review dashboards, hcb card fulfilment, user
> impersonation, customisable shop with regional pricing, auth, FAQ, demo page,
> account management, encrypted DB, lapse + lookout integration, a slack DM bot,
> CDN storage for screenshots, hackatime connection

Euan was careful: "I dont want every ysws to look like this one template, but if
you wanna point ur agent at it and say look at how something is implemented
here, it may be a decent example." `confirmed`.

**This is the closest existing thing to Embassy, and it is a fork of a NestJS and
SvelteKit program, not a Next.js app.** It is also four orders of magnitude
smaller than ours by codebase.

The prior attempt at a shared platform failed. nirvaannn proposed one,
`#ask-the-ysws-orgs` ts `1780832861.603079`, 38 replies. Utkarsh Chandel pushed
back at ts `1780837406.279599`:

> There cannot be one single framework/library to fulfill needs of every ysws.
> Eg:- A general YSWS with fixed rates may only need the data required for
> unified, while something like Stardance would need to store voting. Macondo and
> Stasis needs to store the tiers.

And at ts `1780837560.777399`:

> Any OAuth Library(or something like Auth0)+ Drizzle ORM should give enough
> security

The `ysws.org` platform it eventually pointed at was `jimmydin7/ysws-orgs-dev`,
and it is dead: christian, ts `1780837704.944419`, "i think it shutdown cuz people
just swtiched to joe", and ts `1780837668.360049`, "it's not very documented and
the demo doesnt work". nirvaannn confirmed at ts `1780837647.769539`. Utkarsh at
ts `1780837720.138999`: "Dang Hardcoded Keys wow". `confirmed`. Note that this is
a dead repo with hardcoded keys, and it is public. Worth not reading closely.

sahil gave the other half of the answer at ts `1789084391.338589`: "the problem
ends up being that finding out what's shared is really really hard", and ts
`1789084417.944599`: "and the auxiliary stuff (external integrations) ends up
being the hardest part imo".

---

## 6. What this suggests about our approach, stated plainly

### 6a. Our Unified path is correct. Do not rewrite it.

`CONTEXT.md` §0 worried that we write to the Airtable table and "rely on an
automation we cannot see". That is the documented path, and two experienced
people in `#hq` describe it as a button. `lib/unified.ts` writing the
`YSWS Project Submission` table and leaving the combined justification field
empty is exactly what the guideline tells a smaller YSWS to do.

The finding is not that the path is wrong. **The finding is that nothing has gone
through it.** Zero entries. Somebody has to click the button.

### 6b. The live problem is a missing trigger, not a missing design

This is what I would act on first. The gap-year manual that felix references
three times ("This typa stuff should be in the manual", ts `1785271270.715299`)
documents the button, the scripts, and the lfd template. cloud's own comment in
`#ask-the-ysws-orgs` ts `1791112373.697689` was:

> i have no idea why am i the one telling this, this should be well known way
> before, ive no idea why people gate keep info like this

`CONTEXT.md` R9 already says the operational consequence is to publish the handoff
shape. This research adds the concrete missing fact: **ask our POC for the gap
year manual, or for the button.** kavyansh. got as far as a PAT and no further;
we are in the same position.

### 6c. We are writing 3 of the 7 justification fields, and missing the one marked "Always required"

The guideline's Justification Fields table lists seven. We write three:

| Field | Include when | Embassy |
| --- | --- | --- |
| Hackatime Project Name(s) and Date Range(s) | using Hackatime | writes it, `lib/unified.ts:410` |
| Submitter Hackatime ID | using Hackatime | writes it, `:416` |
| Lapse Link(s) | using Lapse | writes it, `:419` |
| **Specific Technical Features** | **"Always required"** | **absent** |
| Deflation Justification | hours were deflated | absent, though the Ari webhook computes deflation |
| Alternate Tracking Method | not using Hackatime or Lapse | n/a |
| Additional Justification | other fields insufficient | absent |

Spot-check **#14** is "Reviewer justification does not contain all required
elements", and **#15** is "Required evidence (ex. Hackatime projects) cannot be
located using the information provided". Both are "Needs Changes", both remove
the project from Unified, and the guidance is that you cannot fix it after
submission: "the issue should have been resolved before submission to the Unified
Database".

**Specific Technical Features is the one to worry about.** It is human-written by
the reviewer, and Ari gives us `note_to_maker`, which is not the same thing.
Someone has to own writing it. Right now nobody appears to.

Caveat on the column names. The guideline table names the fields "Hackatime
Project Name(s) and Date Range(s)", "Lapse Link(s)", "Specific Technical
Features". Our code uses "Hackatime Project Name(s) **+** Date Range(s)" and
"Lapse **Links, comma-separated**". I could not read the base schema, so I cannot
confirm whether our three column names are exactly right. `unclear`, and worth one
metadata call to settle.

### 6d. Two published rules we do not implement at all

From the Override Hours Spent page, `confirmed`, verbatim:

> If the project is using Hackatime and some amount of time tracked is categorized
> as "ai coding" by Wakatime, that time must be **deflated to at most ⅓ of its
> original amount** unless there is significant evidence proving that more time
> should be credited.

> Time spent on art and asset creation (e.g. sprites, 3D models, sound design,
> level design) may be counted towards the total hours if the assets are part of
> the **core project** [...] art and asset hours must not represent more than
> **25%** (one quarter) of the total approved hour count.

And on fraud:

> Submissions that show clear signs of fraud [...] should **not** be entered into
> the database at all. [...] Do not deflate it to zero; simply do not create a
> record for it.

I grepped the whole repo for `ai coding`, `is_ai`, `art.*25`, `0.25` deflation
logic. **No implementation.** `lib/unified.ts` passes through whatever
`approved_hours` Ari sends.

This is not necessarily a bug. R16 in `CONTEXT.md` says the reviewer decides the
hours, not our snapshot, and pushing our own opinion of the number would be worse.
But if the reviewer forgets the ⅓ rule and the AI coding was material, the record
go to Unified inflated and the fine is ours, because R1 puts vetting on us. Worth
a deliberate decision rather than an accident.

Note also that Ari's approved hours are what we push, and `Hours Spent` in
Unified is the post-deflation number. akira yamanashi in `#hq` ts
`1787068486.754109`: "Normally ysws quality checks are performed by max wofford",
and the linked essay is
<https://news.hackclub.com/essays/quality-integrity-manager/>. So there is an HQ
quality check *after* the program's own review that can deflate again.
Soumil Vyas, `#hq` ts `1787068089.501689`, was caught by exactly this: a $100
grant ordered, "$5 Stack prize" received, no DM about the reduction, and 1.5
hours in the central database. **A second deflation we cannot see or prevent is
normal.** `confirmed` as a described mechanism; I have not verified it in code.

### 6e. Duplicate checking does not need anything we do not already have

We already record `doubleDipYsws` and R14 says we enforce it at push time. Worth
adding that the community-standard check is two public GETs:

- `ships.hackclub.com/api/v1/ysws_entries`, filtered client-side. Proven working
  by Alex Radu, `#hq-engineering` ts `1789845139.729279`.
- felix's Airbridge `filterByFormula` on `Code URL`. `#hq-engineering` ts
  `1789845737.849239`.

Neither needs Unified access, a bridge, or an HQ contact. Our current approach is
at least as good. No change needed, but the finding is that there is no barrier
here that we failed to clear.

### 6f. A full app is unusual, and ours is unusual

State the comparison honestly. Programs with a full Next.js or Rails or Svelte
platform: beest, 3AM, blueprint, playground, out-to-c, stardance, horizons.
Programs with a static page and a form: most of the 234 in the catalog.

Embassy is not the only program doing this. It is in a small group with a large
team behind it, and the closest existing prior art
(`EDRipper/ysws-template`) is a fork of beest rather than anything like ours.
Three things follow:

1. **We should not treat "everyone builds a bespoke app" as normal.** It is the
   minority. sahil's framing, ts `1789082312.227239`: "the point is to innovate :
   D hack club never runs the same irl event twice". That is a real position, and
   it is a deliberate one, not an accident.
2. **A full app buys us nothing on the Unified path.** The guideline is explicit
   that we write an Airtable row. Every feature between our webhook and that row
   is ours to maintain and nobody's to use.
3. **Every feature we add is a support cost.** `#snowglobe-help` is a wall of
   participants blocked on submission. R11 already flagged reviewer burnout. The
   same pressure shows up on the participant side.

### 6g. Two things we could adopt cheaply

- **Airbridge public reads for duplicate checks.** No key, no permission, already
  proven. Low risk.
- **The `3AM` / `Fallout` justification templates.** Not the code, the shape. 3AM's
  `[HACKATIME]` / `[SPECIFIC TECHNICAL FEATURES]` / `[DEFLATION JUSTIFICATION]` /
  `[ADDITIONAL JUSTIFICATION]` blocks map onto the guideline's seven fields and
  would fix 6c. Fallout's `{TOTAL_DEFLATION}` slotting into a sentence is a nice
  touch for the "someone who was not involved should reach the same conclusion"
  standard.

### 6h. What I would not change

- Leaving the combined justification field empty. The guideline says so. 3AM does
  the opposite and 3AM is a large program with a custom review flow, which is the
  other branch of the same rule.
- The GOV.UK direction. It is a design choice, and nothing in this research
  argues against it.
- The passport fulfilment model. It is genuinely unusual, and it is also the main
  prize, and `passports@hackclub.com` handles it.
- The credit shop. It is normal. Snowglobe, beest, 3AM, and dozens of others have
  one.

---

## 7. What I could not find

- **The gap-year manual.** felix references it three times in `#hq`
  (`1785269435.329229`, `1785271261.342579`, `1785271270.715299`). It is not
  public. It is where the Unified handoff is documented, so this is the single
  biggest gap.
- **What "lfd" is.** felix ts `1785271261.342579`: "they can get it from lfd or
  the template". No idea. Could be a person, a repo, or a document.
- **Whether the `Automation - Submit to Unified YSWS` trigger has ever been
  exercised for Embassy.** I cannot see the automation or its logs. Only someone
  with base access can answer this, and it is the question that matters most.
- **The exact column names in the `YSWS Project Submission` table** for the four
  justification fields we do not write. The guidelines give display names, not
  Airtable column names, and the names we do use differ slightly from the doc's.
- **Whether any program other than 3AM uses `bridge.hackclub.com`.** GitHub code
  search for the literal string returns 19 hits, 17 of which are unrelated
  (winter page scripts, sprig consoles, event dashboards). But GitHub code search
  on this machine returned 0 results for `"Override Hours Spent"` and
  `"YSWS Project Submission"`, strings I had already read in a file, so the tool
  is unreliable here and its silence means nothing.
- **Which programs use Ari versus Sidekick versus Airtable interfaces.** There is
  no list. What exists is: Ari at `ari.hackclub.com`, `hackclub/sidekick`
  ("Yet Another YSWS Review and Fulfillment Platform", Svelte, 0 stars), Joe
  which Utkarsh called "perfect as a review platform" but "not really a full ysws
  backend" (`#ask-the-ysws-orgs` ts `1780837749.085869`), and Anson Chung's
  Airtable with two buttons.
- **The Airtable automation's field list.** cloud previously read the base
  metadata and posted six `Automation -` and `Optional -` columns in `#us-east-1`
  ts `1791148005.720609`. Those six are the only automation-adjacent columns
  anyone has named. I did not have a key and did not try to get one.
- **Whether Airtable interface buttons count as the sanctioned trigger**, given
  that the guidelines say "clicking the Automation - Submit to Unified YSWS".
  Presumably the same button, but I did not confirm it.
- **How many programs have actually shipped anything.** 28 of 133 have 3 or fewer
  entries, and 45 catalog entries are still `drafts`. Most programs in the
  catalog have shipped nothing.

---

## 8. Source list

**Slack, read-only, 2026-10-05.** Channels: `#ask-the-ysws-orgs` (`C0A4GF56ZRD`),
`#hq` (`C0C78SG9L`), `#hq-engineering` (`C05SVRTCDGV`), `#meta` (`C0188CY57PZ`),
`#ysws` (`C0710J7F4U9`), `#lounge` (`C0266FRGV`), `#snowglobe-help`
(`C0BNGEZR0P9`), `#help` (`C07TM4C0AQ5`), `#hcb` (`CN523HLKW`),
`#fallout-review` (`C0AGEPQ63DY`), `#stardance` (`C0APH2MMHH7`),
`#ysws-drafts︇` (`C0B9KCZU13N`), `#smol-program` (`C0BCZMK2KED`),
`#embassy-internals` (`C0BNYUHR0KU`), `#us-east-1` (`C0BQY00C7HT`).

Threads read in full: `1789079761.045919` (17 replies, is there a template
platform), `1785261679.969649` (45 replies, staging Unified and the upload
button), `1791109837.880869` (5 replies, who pushes to Unified),
`1791061678.684269` (16 replies, what tools exist), `1789105058.135949` (3
replies, is Unified a website).

**Public web, fetched 2026-10-05.** `ships.hackclub.com/api/v1/ysws_entries` and
`/docs`; `api2.hackclub.com/v0.1/Unified YSWS Projects DB/Approved Projects`
(public read only, no writes attempted); `bridge.hackclub.com` root and one
unauthenticated POST that returned 401; `smol.hackclub.com`;
`snowglobe.hackclub.com`, `3am.hackclub.com`, `beest.hackclub.com`;
`ysws.hackclub.com` via `hackclub/YSWS-Catalog` `api.json`. The GitBook
guidelines at `hackclub.gitbook.io/ysws-project-submission-guidelines`, pages
`llms.txt`, `ysws-project-submission-guidelines`, `spot-checks`,
`override-hours-spent`, `override-hours-spent-justification`, plus one grounded
`?ask=` query. Note that the plain page URL returns 401 to `webfetch` while the
`.md` URLs work.

**GitHub, read-only.** `hackclub` org repo listing, both pages of 100 by
`sort=updated`. Read in full: `hackclub/beest` README, `hackclub/3am-ysws`
(`README.MD`, `.env.example`, `lib/ysws/{client,config,fields,outbox,submissions,validate}.ts`,
`lib/migrate/airtable.ts`, `scripts/migrate-unified.ts`),
`hackclub/smol-platform` README, `hackclub/airbridge` `src/v0.2/README.md` and
`auth/`, `hackclub/fallout` `config/justification_template.txt`,
`samdev-7/hc-rails-starter` README, `hackclub/YSWS-Catalog` README.
Metadata only for the rest.

**This repo, read only.** `CONTEXT.md`, `CODE_STYLE.md`,
`docs/COMMIT-PROTOCOL.md`, `docs/API.md`, `.env.example`,
`lib/unified.ts` (grep for `Justification -`, `Override`, `Bridge`), `git remote
-v`.

No source file was modified. No Slack message was sent.