# OPEN_QUESTIONS.md

Things I could not determine from the sources available to me. Per the brief,
each one records what I searched and what I found, and **none of them blocked the
run**. In every case I either made the safest change or logged the item for a
human with the authority to answer.

Ordered by how much they matter.

---

## RESOLVED LATE, once a real browser was available

The first three questions below existed only because plain `fetch` could not
render JavaScript and hit a 401 on GitBook deep paths. With a Chromium instance
(driving the page's own `getPage` WebMCP tool, which returns the full markdown),
the authoritative sources were readable. **Q1, Q3, Q5 and Q10 are answered**, and
answering them produced four code changes that were not previously possible:

| # | Was | Now |
|---|---|---|
| Q1 | guidelines unreadable | read in full, which produced the duplicate gate and the Code URL probe |
| Q3 | Ari docs behind auth | read via a logged-in browser, **and** `@hackclub/ari` ships `docs/webhooks.md`, which is the better contract source anyway |
| Q5 | "is duplicate detection required?" | **Yes, and the verdict is `Rejected`**, the harshest one, not "Needs Changes". Implemented at push time. |
| Q10 | hours-justification column name unverified | the guidelines say the automation *combines* the individual fields, so requiring the combined field was wrong. Do not paste the repo script as-is. |

Three findings that were not questions at all, because nobody had read the
source:

1. **Awards ignored the reviewer's decision.** `AriReview.approved_hours` was
   never read; credits were paid on our own Hackatime snapshot. Fixed.
2. **A migration would have deleted the passport batches.** `OrderBatch`,
   `OrderBatchPassport` and `ShopOrder.batchId` were created by migration, absent
   from `schema.prisma`, and still queried by raw SQL, so the next migrate
   emitted `DROP TABLE` for all of them. Fixed.
3. **A deflation with no stated reason passes as a normal approval**, the exact
   pattern behind a 100-reply `#meta` thread. Now surfaced, never invented.

New questions are at the end (Q18-Q27).

---

## Q1. I could not read the Unified submission guidelines in full. **High impact.** RESOLVED

**Resolved:** read in full, later in the run, through a logged-in browser session
using the docs' own page-fetch tool. The GitBook host serves deep paths only to an
authenticated caller, which is why every plain fetch here 401s. Reading it
produced R14 (a duplicate is `Rejected`, enforced at push time) and R15 (a Code
URL must be publicly readable, enforced by `checkCodeUrlPublic`), neither of
which existed before.

The search record below is kept because it is the reason the read needed a
browser in the first place. Note that the host is auth-gated again as of this
pass, so the reading cannot be refreshed without a session.

**Why it matters:** this is the rulebook for the exact thing that can fine us.
Every validation in `lib/unified.ts` was calibrated against it, and the deleted
Airtable script was too. I could only confirm the *existence* of the rules, not
their current wording.

**What I did:**
- `fetch("https://hack.club/ysws-rules")` → 200, 388KB of HTML. Content is
  client-rendered; only the sidebar nav is in the raw HTML. Probed for
  `"Playable URL"`, `"Address"`, `"Birthday"`, all absent.
- `fetch("https://hack.club/ysws-rules/required-submission-fields")` → **404**.
  The custom domain serves only the book root; deep paths 404.
- `fetch` on `hackclub.gitbook.io/.../required-submission-fields` → **401
  "Authentication missing to access this content"**. Deep pages on the GitBook
  host are auth-gated.
- `.../llms.txt` and `.../llms-full.txt` → **401**.
- Every `.md` suffix variant → no markdown.
- Attempted to render with a headless browser. No Chrome at
  `/opt/google/chrome/chrome`, no `sudo`, and the bundled Playwright Chromium
  cannot resolve `libglib-2.0.so.0` / `libnspr4.so` in this Nix environment.
  Abandoned per instruction not to get distracted by browser setup.

**What I found instead:** the in-repo script quoted and cited specific rules:
required fields, the Override Hours Spent pair, Spot-Checks verdicts #8/#9/#10/#11,
"over 18 at review", and the Shipped criteria, verified against the live
Unified DB on 2026-10-04 (8450 entries). That is second-hand but recent and
specific, so I trusted it.

**Residual risk:** the rules may have changed since 2026-10-04. The book says
"Last updated: March 2026", and `lfd` explicitly writes that the guidelines
"are meant to evolve". The book also states plainly: "the docs are meant to
define… not a cage" and "If a program comes along tomorrow that might conflict
with a rule, then the guidelines will be revised."

**Who can answer:** `@lfd` (author of the guidelines), via `#hq-engineering` or
`#ask-the-ysws-orgs`.

**Interim posture:** every check fails closed. Over-strict is recoverable by one
resubmission; under-strict is a fine.

---

## Q2. Is there an official minimum age for Unified submissions? **Medium impact.**

`lib/unified.ts:203-213` enforces a floor of 13 and labels it "a local
assumption" that "should be confirmed with HQ rather than described as a rule
that already exists downstream." The published guidelines, as far as I could
establish, describe only an over-18 override, no minimum.

**Searched:** the rendered guideline index (which lists only: Project Exceptions,
Required Submission Fields, Override Hours Spent, Override Hours Spent
Justification, Duplicate and Updated Submissions, Spot-Checks, What Makes a
Project "Shipped"). No minimum-age page exists.

**Interim posture:** kept the floor. It is fail-closed and can only prevent a bad
submission. **But it must never be shown to a user as a Hack Club rule.** If HQ
confirms there is no minimum, this is a policy decision for the program owner, not
a silent code change.

**Who can answer:** `@lfd` or the Quality & Integrity team.

---

## Q3. Ari's public docs are behind a sign-in wall. **Medium impact.** RESOLVED

`https://ari.hackclub.com/docs` returns only "Sign in · ari warf warf!", no
public API reference. The page itself points to `#hq-ari` for HQ and
`#hq-ari-embassy` for contractors, so there is no public documentation to read.

**Consequence:** the webhook contract (`/api/webhooks/ari`) is implemented from
this repo's own code and the prior audit, not from a vendor spec. I can verify
our side is internally consistent and fail-closed; I cannot verify it matches
Ari's current expectations.

**Interim posture:** assume the contract may change; keep the webhook's
verification strict and its failure handling loud. Prefer accepting a decision
only when every check passes.

**Who can answer:** `#hq-ari`.

---

## Q4. Do the three `sharp` test failures also occur in CI? **Medium impact.**

`lib/r2.test.ts`, `lib/image-upload.test.ts` and `lib/image-upload-handler.test.ts`
fail locally with `Could not load the "sharp" module using the linux-x64 runtime`.

**Two possibilities, and they have opposite correct responses:**
1. Local-only (native binary not installed here) → no product change needed;
   the right fix is to make the failure an explicit, honest skip rather than a
   crash that takes down the whole file.
2. Also in CI → the image/build is genuinely broken and image upload is
   untested in the pipeline that ships it.

**Searched:** `.github/workflows/ci.yml` (delegated to the test-fix agent to
confirm against the real install path), `Dockerfile`, and `bun install` output.

**Interim posture:** did not assume (1). Instructed the agent to determine it and
forbid blanket skips that would hide a genuine failure.

---

## Q5. Is duplicate detection a Unified requirement or an optional program control? **High impact.** RESOLVED: it is required

**Resolved:** yes, it is required, and the verdict is harsher than "Needs
Changes". Spot-check verdict #1 is `Rejected`, and it applies to any duplicate
that is not a team project, an update, or an approved cross-program submission.
Staff confirmed cross-program duplicates are policed in `#ysws` and
`#snowglobe-help`. The gate is implemented at push time in `lib/unified.ts`,
reading the `doubleDipYsws` value that was already being recorded and never used,
and it reads `Optional - Override Duplicate Justification`.

The search record below is kept because the "could not render it at the time"
note is the reason the answer took as long as it did.

The Airtable script carried `Optional - Override Duplicate Justification` and
forwarded it to the bridge. `lib/unified.ts`, the path this repo owns, had **no
duplicate concept whatsoever**.

**Searched:** `#meta` for "duplicate" (no substantive result on Unified's
duplicate policy), the `Duplicate and Updated Submissions` guidelines page (could
not render it at the time, see Q1), `SECURITY_AUDIT_OWASP_2025.md`, and the whole
tree.

**Why it matters:** if Unified spot-checks for duplicates and we do not check,
we can push the same project twice and be penalised. If duplicates are instead a
program-level courtesy, adding an aggressive check would reject legitimate
resubmissions after a rejected project, which is actively harmful to makers.

**Interim posture:** superseded. The posture below was the fail-closed half only,
and it was right as far as it went. The detection half is now implemented.

**Who can answer:** answered. `@lfd` authored the page.

---

## Q6. The bridge server behind `SERVER_URL` is invisible to me. **High impact.**

The Airtable script posted a payload including full PII (name, email, birthday,
full address) to an external `SERVER_URL`, authenticated with a shared
`SHARED_SECRET`.

**Searched:** whole-tree grep for `SERVER_URL`, `SHARED_SECRET`, `yswsRecordId`,
`yswsProgramId` → 4 hits, all inside that single file. It is not in this repo.

**Consequence:** the last mile from the program Airtable into Unified is
unauditable from here. That leg is where the live script's missing checks
(D4.1) actually take effect, so its staleness is more consequential than it
first appears.

**Who owns it:** the sponsor's automation, per `ridit` in `#ask-the-ysws-orgs`
("Ur sponsor will push projects to unified"). For this program, cloudglides.

*Later: the script was deleted (Q20), so the symbols no longer appear anywhere in
the tree. The boundary is unchanged and still unauditable from here.*

---

## Q7. Is the minimum-age check in `lib/unified.ts` and the 18-gate in the Airtable script meant to be the same rule? **Low impact, but confusing.**

`lib/unified.ts` did not enforce the over-18 override at all, on the stated
reason that "that gate is evaluated at review, so it is re-checked there rather
than frozen at submission time". The Airtable script *did* enforce it, at 18.

**Why it may be deliberate:** they are two different hops. Embassy writes into the
ops table; the automation forwards from there. If the automation is the gate, the
app need not duplicate it.

**Why it still matters:** if a submission reaches the ops table without a
justification, the automation rejects it and the maker gets an error *after* Ari
approved their project. That is a worse experience than catching it at submit.

**Interim posture:** left the division of responsibility as-is pending Q1/Q6, and
flagged it to the Unified-correctness auditor to assess the maker-facing impact.

---

## Q8. Do we know the review SLA Ari commits to? **Low impact, affects copy.**

`#meta` establishes that review-timeouts are the dominant community complaint
(Macondo: 2-month waits; "the review team was very obviously understaffed"). The
in-repo copy does not state an expected review time.

**Risk:** if the UI or any notification implies a timeframe we cannot meet, that
is exactly the "false promise" criticism in R10.

**Interim posture:** no timeframe is promised anywhere in the app. Deliberate.
Do not add one without a commitment behind it.

---

## Q9. Should the repo's own Airtable script and the live one be reconciled automatically? **Low impact.**

There was no mechanism keeping the copy in `airtable/` in sync with what is
pasted into the live Airtable Automation. They had already drifted (D4.1). This
would have drifted again.

**Interim posture:** flagged as a process risk. A CI check cannot introspect
Airtable. The practical mitigation was to treat `airtable/ysws-submit-to-unified.js`
as the source of truth and re-paste deliberately, not opportunistically.

*Later: moot. The repo copy was deleted (Q20) and `bun run push:unified` is the
path.*

---

## Q10. ~~Is the hours-justification column really named `Automation - Unified Justification`?~~ RESOLVED: the column exists, exactly as named.

**I was wrong about this, and I over-claimed the risk.** I said the name was
unverified and that pasting our Airtable script might fail every record. Reading
the base schema directly (read-only, Airtable metadata endpoint) settles it:

```
PRESENT  Automation - Unified Justification
PRESENT  Automation - Submit to Unified YSWS
PRESENT  Optional - Override Hours Spent
PRESENT  Optional - Override Hours Spent Justification
PRESENT  Optional - Override Age Justification
PRESENT  Optional - Override Duplicate Justification
```

**Why I got it wrong:** I reasoned from the guidelines prose instead of reading
the schema, which costs one API call. I built the whole "do not deploy this"
recommendation around a risk I could have eliminated in a minute. That is the same
failure as the PII key and the Airtable "live gap": asserting a conclusion from
inference rather than checking the thing that decides it.

**What survives from the original concern, and it is narrower:** the guidelines say
a smaller YSWS using Airtable directly should leave the *combined* field **empty**
and let the automation combine the individual `Justification - …` fields, which is
exactly what our app path already writes. So the script's *behaviour* was still
questionable. It would not have failed on a missing column, which is what I
claimed. The actual defect was that it listed the combined field in
`requiredFields`, so a record following the guideline would have tripped our own
check. The script is deleted regardless (Q20).

**Also confirmed while in there:** the base holds **live submissions** with maker
PII populated (name, email, birthday, address, city, ZIP) and
`Automation - Status: "1–Pending Submission"`. That is the *intended* Unified
design, those fields are mandatory on submission, not a mirror defect. Distinct
from the Q14 mirror, which is ours and is not currently configured.

## Q11. The repo's GOV.UK token values have drifted from the live Design System. **Medium impact, deliberately not fixed.**

An audit comparing `app/globals.css` against the live GOV.UK Design System found:

| role | `globals.css` | live GOV.UK |
| --- | --- | --- |
| link | `#1d70b8` | `#1a65a6` (hover `#0f385c`) |
| error | uses `--hc-red` `#e33f54` | `#ca3535` |
| success | uses `#006b3f` | `#0f7a52` |
| surface background | not set | `#f4f8fb` |
| surface border | not set | `#8eb8dc` |
| secondary text | `#484949` | `#484949` ✓ |
| border | `#cecece` | `#cecece` ✓ |

Also: `--govuk-green: #006b3f` is **not** a GOV.UK value at all, and the same
hex `#006B3F` appears again at `globals.css:221` under the name
`--color-pix-purple`, a misleading name for a colour that is not purple.

**The concrete live bug:** `--hc-red: #e33f54` is **4.11:1 on white**, so it
fails WCAG AA for body text. Anything currently rendering `--hc-red` as text is
already a real accessibility failure, independent of any restyle.

**Why I did not fix it:** `globals.css` is shared by the landing page, `/me`, and
every admin page, and it is the single highest-blast-radius file in the repo. A
token-value change is a design decision, not a bug fix, and it is exactly the
kind of unrequested scope change that produces a surprise diff. The brief also
asked for one owner per file, and `globals.css` has no owner in this run.

**Interim posture:** the shop work adopts the tokens **as they currently stand**.
Chasing the live palette is a separate, deliberate pass with one owner on
`globals.css` and a visual review.

**Who should decide:** the program owner, plus a glance at the GOV.UK changelog
to confirm the drifted values are intentional on HC's side.

---

## Q12. `scripts/palette-lint.mjs` enforces the palette we deliberately reverted, and has never run in CI. **Medium impact.**

The linter reports `PALETTE LINT: PASS`, and that PASS is misleading three ways:

1. **Wrong palette.** Its `ALLOWED_HEX` is the navy/yellow landing-rework
   palette (`12133a ffd21f d92b45 ffffdf5 …`), i.e. the aesthetic that commit
   `bed16fe` explicitly reverted. It enforces the look we threw away.
2. **Wrong files.** Its file list includes `ShopGrid.tsx` and `shop.ts`, both
   dead, and **excludes** every live shop file (`app/(site)/me/shop/page.tsx`,
   `BuyItemForm.tsx`, `ShopAdminClient.tsx`, `fulfillment/*`, `globals.css`).
3. **Not wired in.** No reference in `package.json` or any workflow. It has
   never run in CI.

It also cannot see Tailwind arbitrary values (`bg-[#fff]`, `text-[#006B3F]`)
because those live inside JSX strings it never inspects.

**Interim posture:** not trusted as evidence of anything. Fixed as the last step
of the shop work, once the shop is restyled.

---

## Q13. Should `User`'s HCA PII be encrypted at rest? **Highest-impact open item. Needs a human decision.**

**The finding.** Every maker's HCA **legal name, date of birth and full home
address** were written to Postgres in **cleartext**:

- `prisma/schema.prisma:105-113`: `firstName`, `lastName`, `birthdate
  DateTime?`, `addressLine1/2`, `addressCity`, `addressState`, `addressPostal`,
  `addressCountry`, all nullable and unencrypted.
- Written by `auth.ts:230-251` (createUser), `:253-296` (updateUser), `:415-465`
  (signIn refresh).
- Contrast `hackatimeTokenEncrypted` (`:91`) and `lapseTokenEncrypted` (`:98`) on
  the *same model*, which do carry a `v1:iv:ct` envelope via `lib/encryption.ts`.

By contrast `PassportRecipient` **is** fully encrypted, and correctly so. The
encryption model exists and works; it was simply never applied to `User`.

**Why it matters.** R6 classes addresses and birth dates as **Confidential**:
"a leak endangers someone's life". One `pg_dump`, one backup, one read replica,
or one leaked DB credential discloses every maker's home address and DOB in a
single query. This is the exact asset that gets a program fined.

**Why I did not just do it.** I verified the enabling facts and they are
favourable, but the change was still larger than a bug fix:

- I confirmed **nothing queries or sorts on any of these fields.** A grep for
  `address*`/`birthdate` inside Prisma `where`/`orderBy`/`startsWith`/`contains`
  returns nothing. They are write-then-read-only, which removes the usual
  blocker (encrypted columns can't be equality-filtered).
- All eight name/address fields are `String?`, so a `v1:iv:ct` envelope fits
  **with no schema migration**.
- `decryptPII` already returns a non-envelope value as-stored and logs
  `pii_legacy_plaintext_read` at **error** (`lib/encryption.ts:112-118`), so
  reads are **already backward compatible** with today's plaintext rows. A
  forward-only encryption needs no backfill to stay correct.

**So the remaining real work was:**
1. Encrypt the 8 `String?` fields on write in `auth.ts`.
2. Update every reader. Confirmed call sites: `lib/unified.ts:356-367`,
   `app/(admin)/admin/shop/fulfillment/page.tsx:29-50` and `:76-89`,
   `lib/airtable-sync.ts` (the mirror). `app/(admin)/admin/users/[id]/page.tsx`
   selects none of them today.
3. Note that `PII_FIELDS` (`lib/encryption.ts:163`) uses `PassportRecipient`'s
   names (`city`, `stateProvince`, `postalCode`, `country`), **not** `User`'s
   (`addressCity`, `addressState`, …). A `User`-specific list is required, or the
   two will be confused.
4. **`birthdate` is the exception.** It is `DateTime?`, so an envelope does not
   fit without a type change to `String?` plus a migration and a backfill. It is
   read by `calculateAge` (`lib/unified.ts:37`). I recommend doing the 8 strings
   now and `birthdate` as a separate, deliberate migration.

**Why I stopped short anyway.** This touches `auth.ts`, the sign-in path, on a
program that cannot lose a submission, mid-run, with no staging database to test
against. If the reader update misses one call site, makers' names and addresses
silently become `"v1:iv:ct"` strings in Unified, which is a *worse* outcome than
plaintext: it fails R1 and it fails silently. That is the opposite of a
contained fix, and it needs someone who can exercise a real sign-in and a real
push.

**What I recommend.** Do it, in this order, with a real environment:
1. Land the 8 `String?` fields forward-only (no migration, no backfill, reads
   already compatible). Watch the `pii_legacy_plaintext_read` error counter
   already exposed at `lib/encryption.ts:112-118` drain to zero. That counter is
   the backstop and the proof.
2. Then `birthdate` as its own migration with a backfill.

**Related, and smaller: I did fix the cheap parts.** Q14 below.

*Update: step 1 has shipped. See Q22 for what is done and what remains.*

---

## Q14. `AIRTABLE_MIRROR_PII=false` does not scrub what was already mirrored. **Medium impact, partially unfixable.**

`lib/airtable-sync.ts:577-601` only omits fields from the payload. `ensureTable`
returns early when the table exists, so columns are never altered or dropped;
and `changed` is computed over the *post-drop* field list, so a record whose only
delta was a dropped PII column counts as `unchanged` and is never PATCHed.

`.env.example:63-64` **already documents this** ("turning it off stops future
writes but does not scrub columns already mirrored"), so it is a known gap with
no remediation path rather than a hidden one. But an operator who flips the flag
has no way to know the base still holds emails, Slack IDs and Hackatime UIDs.

The mirroring itself is well built and I am not proposing a redesign: the
`Users` table no longer carries `name`/`firstName`/`lastName` **even with the
flag on**, because those are legal-name claims and the mirror is third-party
(`lib/airtable-sync.ts:22-27`), locked by test at `lib/airtable-sync.test.ts:138-147`.

**Interim posture:** I added admin-panel *transparency* (the panel now states
whether the running sync includes PII) rather than pretending to scrub. An
actual scrub needs a one-time reconciliation against the base, which is a
production data operation I will not run unattended.

**Unresolved and worth one question:** has `AIRTABLE_MIRROR_PII` ever been `true`
in production? `.env.example` ships `"false"` and `lib/env.ts:181` types it as an
optional string with no default, so the deployed value is outside the repo. If it
has never been on, this is theoretical. If it has, there may be real PII in the
ops base that only the base owner can assess.

---

## Q15. Can someone win the raffle more than once? **Design question, not a bug.**

`lib/services/raffle.service.ts:29-59` (`getRaffleEntries`) does **not** exclude
previous winners. `RaffleDraw` history is never consulted, so a maker with a long
streak is eligible for, and can win, every draw.

The security sweep looked specifically for a published rule and found none,
grepping `/me/leaderboard`, `/vote` and the admin raffle UI. So this is an
**undecided rule**, not a defect: if repeat winners are intended, the code is
correct as written.

*Interim posture:* left alone deliberately. Silently excluding past winners would
lock out exactly the most active makers, the opposite of what a YSWS wants, and
if one-win-per-programme *is* the rule then the current code is quietly letting
the Streak feature mint prizes repeatedly.

*If one win per programme is the rule:* exclude previous winners in the entries
query, e.g. `AND "userId" NOT IN (SELECT "winnerId" FROM "RaffleDraw" WHERE "publishedAt" IS NOT NULL)`.

**Who can answer:** the program owner. This is a policy call, not a code fix.

---

## Q16. Can a maker influence the avatar URL that HCA returns? **Bounded theoretical SSRF.**

`app/api/avatar/[userId]/[rev]/route.ts:99` does a server-side
`fetch(source, { redirect: "follow" })` where `source` is `User.image`.
`lib/avatar.ts:18-25` checks only that the *scheme* is http/https: no host
allowlist, no private-IP or `169.254.169.254` block, no DNS-rebinding guard, and
`redirect: "follow"` means a legitimate-looking avatar that 302s to cloud
metadata would be chased.

It is **blind** (the body is capped at 512 KB and must be `image/*`, else 404), so
nothing is reflected. And the sweep traced every writer of `User.image`: only
`auth.ts:111` (from the HCA OIDC `avatar`/`picture` claim) and `auth.ts:258`.
**There is no user-facing write path**, so reaching it requires a malicious or
compromised identity provider rather than a maker.

*Interim posture:* rated Low rather than High for that reason, and left as-is
rather than adding a speculative allowlist that could break avatars if HCA changes
its CDN. The hardening, an IP check plus `redirect: "manual"`, is cheap and
recorded here rather than shipped blind.

**Who can answer:** whoever owns the Hack Club ID integration. The question is
whether `avatar`/`picture` in the userinfo response can be influenced by the user
at all.

---

## Q17. Should the shop-order batch tools be org-scoped? **RESOLVED, moot, the chain was deleted.**

The security sweep found that `app/actions/batches.ts` (`createBatchAction`,
`setOrderBatchAction`, `deleteBatchAction`) gate on **ADMIN role only, with no
org scope**, while the passport equivalents were org-scoped earlier in this run.

Impact is **cross-tenant data integrity, not disclosure**: a batch is only a
label, and the CSV/PII exporter *is* already scoped. An ADMIN scoped to org A can
re-file or un-file org B's shop orders. Exploitation requires knowing a foreign
cuid.

*Why it is not done yet:* `app/actions/batches.ts` and `BatchesClient.tsx` were
owned by a concurrent agent at the time of the sweep. The helper and the pattern
already exist (`orgScopeFor` in `app/actions/passport-batches.ts`, documented in
the same style), so this is a mechanical follow-up, not new design.

*Decision:* apply it. Fail closed, matching the passport path, with SUPERADMIN
retaining unrestricted access.

---

## Summary table

| # | Question | Impact | Interim posture | Who can answer |
| --- | --- | --- | --- | --- |
| Q1 | Full Unified guidelines unreadable | High | fail closed | `@lfd`, `#hq-engineering` |
| Q2 | Official minimum age? | Medium | keep floor, don't cite as rule | `@lfd` / Quality & Integrity |
| Q3 | Ari docs behind auth | Medium | assume contract may change | `#hq-ari` |
| Q4 | `sharp` failures in CI too? | Medium | determine, don't blanket-skip | repo/CI |
| Q5 | Duplicate detection required? | High | implemented at push time | guidelines page, `@lfd` |
| Q6 | Bridge server unauditable | High | document boundary | sponsor (cloudglides) |
| Q7 | Age-gate split across two hops | Low | leave split, flag UX | `@lfd` |
| Q8 | Review SLA for user copy | Low | promise nothing | Ari / program owner |
| Q9 | Script drift recurrence | Low | moot, script deleted | process |
| Q10 | Hours-justification column name | resolved | column exists; claim corrected | base owner |
| Q11 | GOV.UK token values drifted from live Design System | Medium | adopt as-is; `--hc-red` is a live AA failure | program owner |
| Q12 | `palette-lint.mjs` enforces the reverted palette, unwired from CI | Medium | don't trust its PASS; rebuild last | repo |
| Q13 | `User` HCA name/DOB/address stored in **cleartext** | **Highest** | eight strings now encrypted; `birthdate` and backfill remain | program owner + engineer |
| Q14 | `AIRTABLE_MIRROR_PII=false` does not scrub | Medium | added transparency, not a fake scrub | base owner |
| Q15 | Can someone win the raffle twice? | Low | **policy call**, left alone | program owner |
| Q16 | Avatar SSRF via HCA-supplied URL | Low | blind, no user write path | HCA integration owner |
| Q17 | Shop-order batch tools lack org scope | Medium | **queued**, apply after current agent | me |

---

## Q18. Should the Playable URL get the same reachability probe as the Code URL? **Decide deliberately.**

I applied a probe to the Code URL and *not* to the Playable URL, which looks
inconsistent. It is not, and the asymmetry is the point:

- A Code URL is **binary**: public or private. GitHub answers 404 to a logged-out
  request for a private repo, so a definitive signal exists.
- A Playable URL is **judgement**: spot-check #10 is "broken or cannot be publicly
  experienced", and the guidelines list what does not count (a GitHub release
  page with only source, anything needing a compiler, Colab/Jupyter notebooks,
  LeetCode solutions). Deciding that mechanically means either an LLM judgement
  call or a fetch-and-interpret, and a fetch that follows a login wall would
  refuse every legitimately gated project.

Both probes share one rule: only a definitive negative (404/401/403) refuses, and
a timeout passes. If you want Playable URL probed too, the only missing decision
is whether a login-walled host counts as a refusal.

## Q19. The guidelines list `Address (Line 2)` as required. We treat it as optional. **Check this.**

The Required Submission Fields table lists `Address (Line 2)` among the fields
that must be filled out. `lib/unified.ts` deliberately treats it as optional and
omits the key when blank: *"Optional; an explicit null would clear a cell filled
in downstream."*

Its description reads "second line of the address (if applicable)", so optional is
probably right and the table is over-broad. **I have not verified it against the
automation that actually enforces it.** If a record has ever been rejected for a
missing Address (Line 2), this is why, and the fix is one line. Ten seconds with
someone who has seen a rejection would close it.

## Q20. ~~Does the repo's Airtable script need rewriting, or is it now superseded?~~ RESOLVED: deleted.

**Decided: deleted.** `airtable/ysws-submit-to-unified.js` is gone (commit
`f374eca`), replaced by the app's own `push:unified`.

Q10 established that requiring `Automation - Unified Justification` was wrong: the
guidelines say the automation *combines* the individual `Justification - …`
fields, and that a smaller YSWS using Airtable directly should leave the combined
field **empty**. Our app path already writes those individual fields, which is
exactly the documented pattern.

Comparing against `hackclub/beest` settled it. Their push is ~70 lines, strips
empty fields, and splits the HCA street address; ours was 407 lines and demanded a
field the guidelines say to leave blank. There was no case for keeping a worse
copy of something that already works.

`AIRTABLE_SCRIPT_DRIFT.md` was rewritten from deploy instructions into a
"do not deploy" note that keeps the reasoning, since the file is what someone
would otherwise find and act on.

**One thing this leaves open, and it is the part that matters:** the *live*
Airtable automation is still the unhardened version, so it does not enforce the
over-18 gate, the Hackatime evidence triple, the private-host refusal, or the
still-image check. If records still reach Unified through Airtable rather than
through our push, **that is a live gap**, not a documentation one. See Q10.

## Q21. Must `ysws_eligible` be true to ship, and is refusing on `null` right? **Confirm; I acted on "likely".**

In `#ask-the-ysws-orgs` (2026-10-04) a maker asked whether `verification_status`
**and** `ysws_eligible` both have to be true to ship. Two organisers answered:
ajay: *"both afaik, cuz without those we cannot ship em anything iirc"*; ridit:
*"Yup"*. The thread then derailed into jokes.

*Confidence: **likely**, not confirmed.* It is two "afaik"-grade replies, not a
written rule, and "iirc" is doing real work in the first one. But the field
already exists in our schema, is populated from HCA in `auth.ts:129-132`, and is
mirrored to Airtable by `lib/airtable-sync.ts`, so it was **stored and displayed
while nothing enforced it**. We checked `verification_status` and not this.

**Shipped:** the push refuses on an explicit `false`, naming Hack Club Accounts as
the place to fix it. The project page shows it too.

**The judgement call worth your review:** an explicit `null`, meaning HCA sent no
flag at all, is allowed through rather than refused, and shown to admins at
neutral tone. Failing closed there would mean an upstream integration change
silently stops the entire programme from shipping, and `null` genuinely means
"unknown" rather than "ineligible". If you would rather it refuse, it is one
condition in `lib/unified.ts` and one test.

## Q22. Existing `User` rows are still plaintext, and `birthdate` is still cleartext. **Follow-ups, not blockers.**

> **Correction (from the owner, and I was wrong to doubt it):** I had been
> reporting that the encryption was inert in production pending
> `PII_ENCRYPTION_KEY`. It is not in question and never was. `.env` has carried
> it, and `docker-compose.yml:157` makes it a **hard startup requirement**
> (`${PII_ENCRYPTION_KEY:?set PII_ENCRYPTION_KEY ...}`), so the container cannot
> boot without it. It has been required in production since before this session.
> I asserted a blocker without checking `docker-compose.yml`, which I had read
> earlier for a different reason. Encrypted values written under the old key
> remain readable under that same key, so the encryption work is live, not
> theoretical.

Q13 is now **done for the eight String columns**: legal first and last name, and
all six address columns are encrypted at rest, on the same key and envelope
`PassportRecipient` has always used. `auth.ts` was the only write path.

Two things deliberately remain:

1. **Existing rows are not backfilled.** New and updated rows are envelopes; rows
   written before this change stay plaintext. The read path handles both by
   design (`decryptPII` falls back to the stored value), so nothing is broken
   today. The data is simply still exposed at rest until it is rewritten.
   `scripts/backfill-user-pii.ts` closes it: dry-run by default, idempotent,
   cursor-paginated, refuses to run without a key, and prints counts and field
   names only. Tested against this database. Running it against production is a
   bulk rewrite of identity columns, which is exactly the operation you want a
   human watching, so that one invocation is deliberately left to a human.

2. **`birthdate` is still a cleartext `DateTime?`.** Encrypting it means changing
   the column to `String?` and touching every reader that wants a `Date`,
   including `calculateAge`, which is the arithmetic the over-18 gate rests on.
   That is the fine path, so it is its own piece of work rather than something to
   fold into an unrelated change. It is a `Date`, not a name or a street, so the
   marginal exposure is lower than the eight columns that are now fixed.

Neither blocks anything. Both are on the record so the state is not mistaken for
"done".

## Q23. ~~Is Ari's `approved_hours` a project total or a per-submission delta?~~ RESOLVED: it is per-ship, post-deflation. Our code is already correct.

**Answered from the Ari docs** (read via a logged-in browser; the SDK types say
only `approved_hours?: number` and never define it).

**Your reading was right, and it is the third option I had not separated out:**
`approved_hours` is **the total the reviewer approved for that ship, after any
deflation.** It is not a delta, and not a pre-deflation figure.

Three pieces of evidence:

1. **Ari's own worked example.** `approved_hours: 33` with
   `deflation_reason: "Cut from 35h to 33h: the last two commits are README edits"`.
   So 33 is the **post-deflation** number, which is exactly what we pay out.
2. **`program_hours` is described as** *"reviewer-deflatable (a reviewer can
   lower the number, never raise it)"*. Deflation is a first-class, downward-only
   operation on the ship's total, which is why `approved_hours` is the
   authoritative post-review figure rather than a raw evidence total.
3. **Ari versions ships per project, and each version carries its own review.**
   *"sending the external_id again ships the project again as a new version."*
   So a resubmission is a **new ship with its own `approved_hours`**. There is no
   project-level accumulator for a single field to be a delta into.

**Consequence: no code change.** The webhook already pays
`creditsForHours(approved_hours)`, falling back to `hackatimeHours` only when
Ari sends no figure. That is correct under this reading. The commit that
introduced it (`0acf182`) was right for a better-stated reason than the one it
gave.

**One thing this does *not* settle.** `hackatimeHours` on our side is the
cumulative Hackatime snapshot across all the maker's work, while Ari's
`approved_hours` is scoped to the ship. On a **resubmission** those legitimately
differ, and our fallback would pay the cumulative figure. That only matters when
Ari omits `approved_hours` entirely, which the docs do not suggest happens for a
decided ship. Worth one line of defence rather than a redesign: if a submission
has an `ariSubmissionId` (so it has been through Ari) and Ari sent no figure,
that is a contract violation, not a case to guess at. Logged as Q27.

**Also settled:** the cross-program duplicate rule is real, twice, from staff:
`.#ysws` (*"you can't submit the same project to two different programs"*) and
`#snowglobe-help` (*"your jumpstart project cannot be used for another YSWS"*).
Our push-time duplicate gate is aimed correctly.

## Q24. Should `approved → approved` be refused, or surfaced? **Low impact, but currently invisible.**

beest refuses outright:

> Project is already approved. Send to "changes needed" first if you need to
> re-review.

Ours returns `null` from the `review.approved` branch when `creditsAwarded !==
null`. Idempotent as a guard, correct as an award, but a genuine second approval
is then silently dropped. An admin looking at the project page sees nothing at
all, with no indication that a decision arrived and was ignored.

Worth logging rather than changing silently. Not urgent: the credits are correct
either way.

## Q25. Two reviewer policies in `good-review.md` that we collect but never act on. **Org calls, not code bugs.**

`hackclub/beest/docs/good-review.md` is HQ's actual reviewer guidance and is worth
reading in full. Two things it says that our data model already supports and
nothing enforces:

1. **Commit density: "~1 commit per hour."** The concrete form of the guideline's
   "multiple commits". A heuristic, not a rule, and I would not automate it.
2. **AI usage: "30% declared is the maximum okay amount. I will often halve for
   AI."** We collect `Project.aiDeclaration` and never read it.

Both are policy decisions for the org, not defects. Recorded so they are not
mistaken for oversights.

## Q26. `User.addressLine1` can contain a newline, so Unified receives a two-line address in a one-line field. **Real, and confirmed on our own data.**

Found while comparing our push to `hackclub/beest`'s. Their
`project-airtable-sync.service.ts` splits the HCA street address before writing it:

```ts
const streetLines = (address.street_address ?? '').split(/\r?\n/);
// 'Address (Line 1)': streetLines[0]
// 'Address (Line 2)': streetLines.slice(1).join(', ')
```

We do not. `auth.ts:466` takes `street_address` whole:

```ts
take("addressLine1", address?.street_address ?? primaryAddress?.line_1);
```

**Confirmed on our dev data, not inferred:** the one user row with an address has
`addressLine1` of length 40 **containing a newline**, and `addressLine2` is null.
So Unified would receive `123 Example St\nApt 4B` in the Line 1 field, with Line 2
never populated.

**Why it matters:** an address with an embedded newline can be mis-parsed
downstream, and it is the one required address field most likely to be silently
mangled. It is also the mechanical explanation for a detail in my own commit log
earlier today: a verification regex flagged that row and I concluded the *data*
was fine and the regex was wrong. The data is fine; the field is still wrong for
its destination.

**Not fixed here** because the fix belongs at write time in `auth.ts`, splitting
`street_address` into the two columns on the way in, rather than at push time
where we would be papering over a malformed stored value. That is a schema-shaped
decision about existing rows and belongs with whoever owns the HCA sync.

---

## Q27. Should we refuse an approval that arrives with no `approved_hours` at all? **Small, and now defensible.**

Follow-on from Q23. Our webhook falls back to `submission.hackatimeHours` when
Ari sends no figure. That fallback is right for a submission that has never been
through Ari, and wrong for one that has, because `hackatimeHours` is the
cumulative Hackatime total across all of a maker's work, while Ari's figure
is scoped to the ship. On a resubmission the two diverge and the fallback would
over-pay.

Ari's docs do not suggest a decided ship arrives without a figure, so this has
not been observed. But the guard is cheap and fails toward the maker: if
`ariSubmissionId` is set and no figure arrived, surface it as a contract problem
rather than silently paying out a cumulative number. The award is already
corrected by `reverseSubmissionCredits` on a revert, so refusing here does not
strand anybody; it defers to a human.