# Fine-risk audit of the Unified push

Read-only pass over `lib/unified.ts`, everything that calls
`pushFinalSubmission`, the image path, the duplicate path and the PII surfaces.
Nothing in source was changed.

Every finding below has a worked example traced through the code that exists
today, not through what the code says it intends. Where I ran the code to check
a claim, the claim was reproduced against this tree.

## What I treated as a fine

From `CONTEXT.md`: spot-check verdicts #1 (duplicate, `Rejected`), #8 (a
required field missing or blank), #9 (a screenshot that is not an image or is
animated), #10 and #11 (a malformed or non-publicly-readable URL), #12 (not
reproducible). Plus R1, a submitted-but-invalid record is our liability, and
R13, do not weaken a rule to make a push succeed.

Ranked by blast radius, worst first.

---

## 1. There are two write paths into the ops table and only one of them is guarded

`AIRTABLE_SCRIPT_DRIFT.md:69-71` says it in plain words: "The live automation is
the *unhardened* version, so it enforces none of the first four." The first four
on that list are the over-18 gate, the Hackatime evidence triple, private and
reserved host refusal, and still-image extensions only.

The ops base (`tblIZnsWz1Tj07Nnv`) holds our record, and a sponsor-run Airtable
automation is what forwards it to Unified. That automation runs code that is not
in this repository and predates every check in `lib/unified.ts`. Our
`pushFinalSubmission` writes into the same table and cannot see or constrain what
the automation forwards.

Worked example. A maker, or an admin, edits the one existing row directly in
Airtable and sets `Playable URL` to a dead URL, clears `Screenshot`, or fills in
`Automation - Submit to Unified YSWS` by hand. Nothing in `lib/unified.ts` runs.
The automation forwards it. Verdict #8, #10 or #11 fires on our program's row.

The second half of this finding is sharper. Our own push does not check whether
a row for the same work already exists in the ops table. The only duplicate
defence is the `doubleDipYsws` column on `Project`, and per finding 4 that check
is stale, URL-only, and fails open. So the "one write path" property does not
even hold inside our own push.

---

## 2. When `R2_PUBLIC_URL` is unset, the Screenshot URL we write needs a login

`imagePublicBase()` (`lib/r2-public-url.ts:1-8`) prefers `R2_PUBLIC_URL` and
falls back to `${AUTH_URL}/api/images`. `.env.example:98` ships
`R2_PUBLIC_URL=""`, so the derived form is the documented default.

`proxy.ts:32-39`:

```ts
function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))) return true;
  if (pathname.startsWith("/api/")) return false;
  return STATIC_ASSET_PATTERN.test(pathname);
}
```

`/api/` returns false before the static-asset check ever runs, so
`/api/images/...` is not public. `proxy()` at `:60-65` redirects any
unauthenticated request on a non-public path to
`/api/auth/signin?callbackUrl=...`.

`storeImageUpload` (`lib/r2.ts:84`) builds the stored `thumbnailUrl` from that
same base. `lib/unified.ts:567` feeds it to `checkScreenshotUpload`, which
validates the origin and the path shape and nothing else. So the validation
passes and the URL is written.

Worked example, verified in this tree:

```
R2_PUBLIC_URL=""  AUTH_URL="https://app.example.test"
checkScreenshotUpload("https://app.example.test/api/images/thumbnails/abc/deadbeef.png")
  -> {"ok":true,"filename":"deadbeef.png"}
```

The consumer of that URL is Airtable, on our POST, and it fetches server-side
with no session. It gets a 302 to an HTML sign-in page. A Unified reviewer
opening the Screenshot gets the same redirect. That is verdict #9 (the
attachment is not an image) and #11 (the URL is not publicly readable).

I could not determine whether Airtable rejects the whole POST with a 422 on a
failed attachment fetch or silently stores the fetched body. If it 422s, the
push fails and there is no fine, only a stall. If it stores, there is a fine.
That is the difference between a bug and a cancelled project and I cannot settle
it without a live POST, which I am not authorised to make.

The test suite does not cover this shape. `lib/unified.test.ts:15` pins
`R2_PUBLIC_URL` to `https://img.example.test` in `beforeEach` for the whole file.
The one test that touches `AUTH_URL` (`:269-278`) deletes both variables and
asserts the "no image host configured" error. `lib/unified-push.test.ts:104,119`
does the same with `R2_PUBLIC_URL`. There is no test anywhere that runs
`checkScreenshotUpload` against a base derived from `AUTH_URL`.

Whether production actually sets `R2_PUBLIC_URL` is the deciding fact and I
cannot read production environment.

---

## 3. The idempotency claim never expires, so one crash bricks the push forever

`lib/unified.ts:587-600`:

```ts
const wonClaim = await prisma.submission.updateMany({
  where: { id: submissionId, unifiedClaimedAt: null },
  data: { unifiedClaimedAt: new Date() },
});
if (wonClaim.count !== 1) {
  const settled = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { unifiedAirtableRecordId: true },
  });
  if (settled?.unifiedAirtableRecordId) {
    return { ok: true, recordId: settled.unifiedAirtableRecordId, updated: false };
  }
  return fail("Another Unified push is already in flight for this submission.");
}
```

There is no TTL. The `where` clause tests only `unifiedClaimedAt: null`, never
`unifiedClaimedAt: { lt: someCutoff }`. The claim is cleared in exactly three
places: `fail({ releaseClaim: true })` at `:490`, and the success path at
`:647`. Both are inside the same process invocation.

Worst-case push duration, from the constants in the file:
`checkCodeUrlPublic` aborts at 5s (`:282`); `airtableRequest` retries 5 times
(`:440`) with `fetchWithTimeout` at `DEFAULT_TIMEOUT_MS = 10_000`
(`lib/http.ts:1`) and backoff of 250, 500, 1000, 2000 ms (`:470`). That is about
60 seconds of work inside a webhook request that Ari is waiting on
(`app/api/webhooks/ari/route.ts:231-232`).

Worked example. The Next server is killed at t+35s, mid-retry. `unifiedClaimedAt`
is set and never cleared. Every subsequent push, from the admin button
(`app/actions/admin-projects.ts:271`), from `settle-approved.ts:105`, or from
Ari's own retry, takes the `wonClaim.count !== 1` branch. No record id exists,
so it returns "Another Unified push is already in flight for this submission."
forever. The operator re-runs it, sees the same message, and concludes another
process is running. There is no admin control to clear the claim and no repair
script (`grep` for `unifiedClaimedAt` across the tree hits only `lib/unified.ts`,
its two test files, the schema and one migration). Recovery is a hand edit in
Postgres.

This is the R10 failure applied to operators instead of makers: a refusal the
reader cannot act on.

The same branch has a second defect. When `settled?.unifiedAirtableRecordId` is
set it returns `{ ok: true, updated: false }` without touching
`unifiedSentAt` and without clearing the claim. So the run reports success,
`unifiedSentAt` stays null permanently, and the claim stays held. The admin UI
compounds it: `lib/services/admin-attention.ts:43-57` renders "In Unified ·
Record recXXX" off `unifiedAirtableRecordId` alone, with no tone of warning
when `unifiedSentAt` is null. An operator looking at that page sees no error and
no evidence that the push path is wedged.

Nothing retries on a schedule. There is no cron in this repo (no `crons` key in
any config, no cron route under `app/api`). The only retry paths are a human
clicking a button and `scripts/settle-approved.ts`.

---

## 4. The duplicate gate is stale, compares URLs only, and fails open on any outage

Verdict #1 is the harshest in the table, `Rejected`, not "Needs Changes".

Three separate defects, all confirmed by reading `lib/double-dip.ts` and its two
writers.

**It is not re-run at push time.** `doubleDipYsws` is written on every
submission attempt (`app/actions/submissions.ts:116-128`) and by an admin
re-check (`app/actions/admin-projects.ts:449-451`). `pushFinalSubmission` reads
the stored column (`lib/unified.ts:576`) and never calls `findDoubleDip`.

Worked example. Monday 09:00 the maker submits. No match, column is null.
Tuesday 14:00 Macondo approves the same repo into Unified. Tuesday 16:00 Ari
approves ours and the webhook auto-pushes. The push reads the null column from
Monday, finds nothing, and writes the record. Unified now holds two entries with
the same `code_url` and verdict #1 is `Rejected`.

**The lookup is cached for 12 hours.** `CACHE_TTL_SECONDS = 60 * 60 * 12`
(`lib/double-dip.ts:5`). Even if the check were re-run at push time it would be
up to 12 hours stale.

**It fails open.** `loadYswsEntries` returns `[]` on a redis read throw
(`:74-75`), on a non-ok response (`:83`), on a zero-length array (`:86`) and on a
fetch throw (`:92-94`). `findDoubleDip` returns `[]` when the feed is empty
(`:111`). `[]` is indistinguishable from "no match", so a ships.hackclub.com
outage, a rate limit, or a schema change on their side silently disables the
gate for every maker.

`SECURITY_AUDIT_OWASP_2025.md:277` already flags the `[]`-means-no-match
problem, and attributes it to `lib/double-dip.ts:83-105`. It is still there. What
has changed since that audit is that the value now gates a fine rather than only
decorating an admin panel, so the same code is now load-bearing in a way it was
not when the finding was written.

**What it compares.** Only `code_url` and `demo_url`, via
`normaliseRepoUrl` (`:26-43`), which lowercases the whole host and path. That
catches `github.com/Foo/Bar` against `github.com/foo/bar`, which is right,
because GitHub paths are case-insensitive. It produces false positives on hosts
with case-sensitive paths, and it produces false negatives whenever the same
work is reachable at two URLs: `github.com/a/b` against `gitlab.com/a/b`, a demo
behind and in front of a redirect, or the same project submitted twice with the
demo URL changed. `hours` is fetched from the feed (`:14`) and never compared, so
R14's "the same work with the same hours" is not implemented. `github_username`
is fetched (`:59`) and never compared, so one maker shipping the same repo twice
under two projects is not caught at all.

Nothing at the database level backs it up either. `Submission` has no unique
constraint on `unifiedAirtableRecordId` (`prisma/schema.prisma:454`, with the
indexes at `:470-475`), so the upsert key is a convention read back by
`pushFinalSubmission` at `lib/unified.ts:603-613` and not enforced anywhere. If
two Submission rows ever pointed at the same record, the second PATCH would
silently overwrite the first's fields.

---

## 5. The Playable URL is never probed at all, and the Code URL probe fails open

`checkCodeUrlPublic` is called on `githubUrl` only (`lib/unified.ts:582-584`).
`playableUrl` goes through `checkProjectUrl`, which is purely syntactic. Nothing
in the repo makes an HTTP request to the demo URL.

`checkProjectUrl` accepts a host if `hostname.includes(".")`
(`lib/unified.ts:68-69`, `:104`). Verified in this tree:

```
checkProjectUrl("https://x.y/", "Playable URL")             -> ok, "https://x.y/"
checkProjectUrl("https://localtest.me/", "Playable URL")     -> ok
checkProjectUrl("https://192.0.2.10/", "Playable URL")       -> refused (caught by the a===192&&b===0 rule)
checkProjectUrl("https://203.0.113.7/", "Playable URL")      -> ok   (TEST-NET-3, not in the blocklist)
checkProjectUrl("https://198.51.100.9/", "Playable URL")     -> ok   (TEST-NET-2, not in the blocklist)
checkProjectUrl("https://192.88.99.1/", "Playable URL")      -> ok   (6to4 relay anycast, not in the blocklist)
```

The three reserved ranges that are missing do not resolve on the public
internet, so the URL is dead for a reviewer. That is #10 or #11.
`localtest.me` is a real domain that resolves to `127.0.0.1`, which is the same
name-versus-address mistake as `FINDINGS.md` #3, one layer down. Nothing here
fetches the host, so there is no SSRF here, only a broken record.

The Code URL probe is worse. `lib/unified.ts:292-306`:

```ts
if (res.status === 404 || res.status === 401 || res.status === 403) { ...refuse... }
return { ok: true };
} catch {
  return { ok: true };
}
```

Everything that is not a definitive 404, 401 or 403 passes, including:

- a 5xx. A repo fronted by a proxy that returns 502 on an unauthenticated
  `HEAD` passes the probe and fails the spot-checker's #11.
- an abort. The 5s `AbortSignal` at `:282` lands in `catch` and passes.
- a login wall that answers 200. For a non-GitHub host the probe sends
  `method: "HEAD"` with `redirect: "follow"` (`:285-286`). A demo behind Cloudflare
  Access or a basic-auth proxy that redirects to a login page returns 200 at the
  login page. The probe passes. The Unified reviewer gets a login form, which is
  #11 and #12.

The last one is the realistic version. It needs no attacker, just a demo that
someone later put behind auth, and the probe's job was exactly to catch that.

The mirror-image defect is a false refusal. For GitHub the probe calls
`GET api.github.com/repos/owner/repo` unauthenticated
(`:278-289`). Unauthenticated GitHub API is 60 requests an hour per IP. A 403
from rate limiting is indistinguishable from a 403 from a private repo, and both
produce the message "which is what a private or deleted repository looks like".
A maker with a perfectly public repo is told their repo is private and cannot
act on it. That is finding 3 applied to a valid submission.

---

## 6. The Code URL probe checks none of what R15 actually requires

R15 quotes the guidelines: "A repository with a single commit is not
acceptable. Code URL must be public, open source, and must contain a README."
Ari's contract adds: "Private repos return no commits."

For a GitHub URL the probe fetches the repository object and reads
`res.status`. The response body is never parsed (`lib/unified.ts:284-302`). So
`size`, `pushed_at`, `fork`, `archived`, `private` and the README's existence are
all unread. Four requirements in R15 are unchecked:

- **more than one commit.** An empty public repo returns 200 and passes.
- **a README.** A repo with only a `.gitignore` returns 200 and passes.
- **open source.** A public repo with no licence passes.
- **private.** `GET /repos/{owner}/{repo}` returns 404 for a private repo, so
  this one is covered by accident, and Ari records no commits for it, which is
  why the check exists at all.

So #12, "not reproducible", is live for a public repo with a single empty
commit. Nothing in `lib/unified.ts` looks at commits.

---

## 7. The screenshot check reads the filename, never the bytes or the object

`checkScreenshotUpload` (`lib/unified.ts:128-216`) validates: https scheme,
origin equals the image host, path is under an upload prefix, exactly three
path segments, and the last one's extension is in `STILL_IMAGE_EXTENSIONS` or
not in `REFUSED_SCREENSHOT_EXTENSIONS`.

It never checks that the object exists, never checks that the bytes are an
image, and never checks that the middle segment is the submitting maker's id.

The bytes are trustworthy on the one path that writes them. `normalizeImage`
(`lib/image-upload.ts:46-62`) runs everything through sharp with `pages: 1` and
`failOn: "warning"`, so an animated GIF in becomes a still WebP out, and
`storeImageUpload` (`lib/r2.ts:72-82`) always names the key `*.webp` with
`ContentType: "image/webp"`. That path is sound and I could not fault it.

The gap is that `Project.thumbnailUrl` is not only written by that path.
`app/actions/me.ts:95` accepts `thumbnailUrl: httpUrl.optional()`, and
`app/(site)/me/ProjectForm.tsx:322` submits it as a plain hidden input. A maker
can edit that input in devtools and save any http(s) URL they like.
`lib/unified.test.ts:247-254` acknowledges this in a comment: "the cheapest way a
.gif or an HTML page reaches a record." The existing tests only cover a
non-`.gif` extension and a foreign origin, both of which are refused.

`STILL_IMAGE_EXTENSIONS` contains `webp, png, jpg, jpeg, avif, heic, heif`. The
serving route only serves one shape:
`app/api/images/[prefix]/[userId]/[file]/route.ts:18` requires
`/^[a-f0-9]{32}\.webp$/`. So every extension other than `.webp` is guaranteed to
404.

Worked example, reproduced in this tree:

```
R2_PUBLIC_URL="https://img.example.test"
checkScreenshotUpload("https://img.example.test/api/images/thumbnails/abc/deadbeef.png")
  -> {"ok":true,"filename":"deadbeef.png"}
```

Airtable then fetches that URL and gets `404 Not found` with
`Content-Type: text/plain` from `route.ts:19`. As with finding 2, whether
Airtable 422s the POST or stores the 404 body is something I cannot determine
without a live POST.

The same missing check lets a maker point `thumbnailUrl` at another maker's
upload:

```
checkScreenshotUpload("https://img.example.test/api/images/thumbnails/SOMEONEELSE/0123456789abcdef0123456789abcdef.webp")
  -> {"ok":true,...}
```

`decoded[1]` is never compared to `submission.userId`. The result is still a real
image, so no published verdict fires, but the screenshot is not this maker's
project, which is a reproducibility question a reviewer will ask.

Note also that `lib/image-signature.ts` exists and does exactly the byte check
this path lacks, with `detectImageMime` covering JPEG, PNG and WebP magic
numbers. Grepping the tree, it is used only by `lib/avatar.ts`. The check that
exists in this repo for the wrong feature is not wired to the feature that needs
it.

On durability: `R2_PUBLIC_URL` is a stable origin with an immutable
`Cache-Control`, and R2 object keys are not presigned, so the URL itself does not
expire. The Airtable CDN expiry of about two hours that `CONTEXT.md:288` records
applies to the `v5.airtableusercontent.com` URL Airtable hands back after it
copies an attachment, not to the URL we write. `checkScreenshotUpload` is right
to refuse to extension-sniff an extensionless URL (`FINDINGS.md`'s "never
extension-sniff a screenshot URL") and I found no way to force one into
`screenshotUrl`. Two smaller durability notes: `scripts/cleanup-uploads.ts:28-46`
treats an object as referenced when `Project.thumbnailUrl` contains its key, so
editing a project's thumbnail after the push makes the old object collectable;
and Airtable's copy, not R2's, is what survives that. Neither is a fine.

---

## 8. Blank and junk: the guards that use truthiness, and the fields with no validation

`isBlank` (`:31-40`) is the right tool and it is applied to thirteen of the
fields. Three places use plain truthiness instead, and they are the ones that
feed fields R17 says the automation reads.

`lib/unified.ts:540-544`:

```ts
if (
  !submission.hackatimeSourceUid ||
  submission.hackatimeSourceProjects.filter(Boolean).length === 0 ||
  !submission.hackatimeSourceStartDate
) { ...refuse... }
```

`filter(Boolean)` does not trim, so `["  "]` survives, and
`!hackatimeSourceStartDate` does not trim, so `"  "` survives. The consequence at
`:409-414`:

```ts
fields["Justification - Hackatime Project Name(s) + Date Range(s)"] =
  input.hackatimeStartDate
    ? `${input.hackatimeProjects.join(", ")} (tracking since ${input.hackatimeStartDate})`
    : input.hackatimeProjects.join(", ");
```

A whitespace-only project name and a whitespace-only start date produce
`"   (tracking since   )"`, which is written to Unified as the Hackatime
evidence field. In practice this is hard to reach: `hackatimeSourceStartDate` is
always the `YSWS_START_DATE` constant (`app/actions/submissions.ts:133`) and the
names are trimmed and de-blanked in `app/actions/me.ts:68-69`. It is reachable
only through a hand edit or a future writer. Reported because the guard is
visibly inconsistent with the thirteen that use `isBlank`, and the next person to
add a field will copy whichever one they are looking at.

Then the fields that are non-blank but unvalidated. `isBlank` returns `false` for
all of these (reproduced in this tree):

```
"  Jane  "  -> false      "."          -> false
"Unknown"   -> false      "-"          -> false
"0"         -> false      "test"       -> false
```

So `First Name`, `Last Name`, `Address (Line 1)`, `City`, `State / Province`,
`ZIP / Postal Code`, `Country`, `Email` and `Description` (`:321-336`) are checked
for blankness only. There is no length check, no character check, no format
check and no trimming. A maker with `State / Province` set to `"-"`, or `City`
set to `"test"`, or `First Name` of `"  Jane  "` with the padding intact, passes
validation and reaches Unified.

The whitespace case is the one worth separating out. `checkProjectUrl` trims its
input (`:46`) and `formatDiscovery` trims (`:258`, `:261`), but the thirteen
`isBlank` fields are written exactly as they came out of
`decryptPIIFields`. `isBlank` trims for the purposes of its own decision and
discards the result. Whether a Unified spot-checker treats `"  Jane  "` as blank
depends on their tooling and on whether the field has Airtable's `trimWhitespace`
option enabled, which is a field-level setting in the base UI, not something the
API applies. I could not read the base's field options.

The address and name fields come from HCA via `auth.ts:66-89`, so most of this is
not maker-controlled. But `Email` is `User.email` and `Description` is
`submission.description ?? project.description`, and the maker can type anything
into a description.

`GitHub Username` (`:415-424`) is guarded by `isBlank` and then written raw:

```ts
if (!isBlank(input.githubUsername)) {
  fields["GitHub Username"] = input.githubUsername;
}
```

It is `user.hackatimeGithubUsername`, a free string from Hackatime
(`auth.ts` never validates it). No pattern check, no length check, no trim, no
lowercase. `" octocat"` and `"octocat "` and `"https://github.com/octocat"` all
ship. And it is not cross-checked against the `Code URL`, so a maker can point
`Code URL` at a repository they do not own while the record claims a GitHub
username that does not own it either. Nothing looks at ownership.

`How did you hear about this?` is the one place that is properly bounded:
`app/actions/discovery.ts:12-25` enforces a `z.enum` on `source` and a max length
on `detail`, and `formatDiscovery` resolves all four enum values through
`DISCOVERY_LABELS` (`:246-251`) so no free text reaches the label position. No
finding.

---

## 9. The age gate: correct for every case the tests cover, and one untested input can skip it

`calculateAge` (`:22-27`) is UTC on both sides. Verified, for "today" being
2026-10-05:

```
birthdate 2008-10-05T00:00:00Z   (exactly 18 today)        age 18  -> refused
birthdate 2008-10-06T00:00:00Z   (18 and one day ago)      age 17  -> passes
birthdate 2010-06-15, now 2026-05-09T23:59:59Z             age 12  -> refused
birthdate 2010-06-15, now 2026-05-10T00:00:00Z             age 13  -> passes
```

Exactly 18 is refused and 18-and-a-day passes, which is R3 done correctly: the
override is pulled forward to 18 so the justification exists before review. The
boundary is on the right side. R4 holds.

Two ways it can still be fooled, both conditional on HCA's claim format, which I
could not determine.

**A birthdate with a non-UTC offset shifts the calendar day, and a later day
gives a younger age.** `auth.ts:185`, `:228` and `:356` all do
`new Date(extra.birthdate)` with no normalisation, so whatever offset HCA sends is
preserved into `User.birthdate`, and `Birthday` at `:397` is
`toISOString().slice(0, 10)`, which is UTC. Reproduced:

```
real date of birth 2008-10-05, HCA sends "2008-10-05T13:00:00-11:00"
stored birthdate   2008-10-06T00:00:00.000Z
Birthday written   "2008-10-06"     <- wrong day, in Unified, forever
calculateAge on 2026-10-05          -> 17
true age on 2026-10-05              -> 18
```

That is an 18-year-old passing the under-18 gate and reaching Unified without the
`Optional - Override Age Justification` the guidelines require. The stored
`Birthday` is also off by a day from the maker's real date of birth, which is a
Confidential field going into Unified wrong.

The other direction over-refuses, which is safe: `2008-10-05T00:00:00+14:00`
stores as `2008-10-04T14:00Z` and reads as 18 today when the true age is 18 as
well, and the Birthday written is a day early. Every existing test uses
`...T00:00:00Z`, which is the one shape that cannot move.

**An Invalid Date fails both comparisons.** `NaN < 13` is false and `NaN >= 18`
is false, so an unparseable birthdate passes the minimum and passes the
override. Verified: `calculateAge(new Date("nope"), now)` returns `NaN` and both
guards pass. `buildUnifiedFields` guards with `if (!input.birthdate)` at `:324`,
which an Invalid Date satisfies. In practice Prisma will not load one, because
`new Date("garbage")` at write time would have thrown, and if it had not,
`:397`'s `toISOString()` would throw a RangeError and `fail()` would catch it.
The window is narrow, but the code has no guard of its own.

`yswsEligible` (`:369-378`) refuses on explicit `false` and passes on `null`.
`lib/services/admin-attention.ts:77-97` already surfaces "YSWS eligibility
unknown" to admins, so the fail-open is documented and visible. The risk is not
`null`, it is staleness. `auth.ts:391` writes the flag only when HCA sends it, on
sign-in. So `User.yswsEligible` is whatever the maker's most recent sign-in
saw. Worked example: a maker signs in Monday and HCA returns `true`. Tuesday
HCA revokes their eligibility. Wednesday an admin pushes their approved project
and the gate reads Monday's value. There is no live check and no re-read at push.
`verificationStatus` and all thirteen PII fields are the same snapshot for the
same reason, so a maker who moves house after their last sign-in has a stale
address written to Unified.

---

## 10. `typecast: true` on every Airtable write

`airtableRequest` sends `typecast: true` on both POST and PATCH
(`lib/unified.ts:451`). Its effect is that Airtable will not reject a value
that does not match an existing single-select option; it creates the option.

I could not determine the field types in the ops base. `OPEN_QUESTIONS.md:261-274`
records that the schema was read and lists five column names, all of them
free-text or automation columns, but not the types. So this is conditional: if
any field we write is a single-select whose options are curated by HQ, our push
can create options in HQ's dropdown. `Country` is the one I would check first,
because we write a raw HCA country string with no normalisation and no enum.

Flagged as a question rather than a finding for that reason.

---

## 11. PII surfaces

`lib/logger.ts:5-23` redacts `email`, `birthdate`, `firstName`, `lastName`, all
six address fields, `slackId` is not in the list. I found no log statement that
writes a `User` record, so this is fine today, but `slackId` and `hcaId` are
absent from a redaction list that otherwise covers the same row, and both appear
in the Ari payload (`lib/ari.ts:202`). Adding one log call that takes a user
object would leak them.

**The Ari payload itself is clean of addresses.** `lib/ari.ts:195-224` sends
`maker.email`, `maker.name`, `slack_id`, `hackatime_id`, the repo and demo URLs,
the thumbnail URL, the Hackatime project names, and journals. No address, no
date of birth. R5 is honoured on the path I can see.

**Journal content reaches Ari.** `buildAriJournals` is fed
`project.journalEntries` at `:189` and the content goes into `payload.journals`
at `:211`. Journal content is maker-written free text of up to 5000 characters
(`app/actions/me.ts:134`). A maker who pastes their home address into a journal
entry puts it in the Ari payload, which is a third-party system with its own
reviewers. We cannot prevent that and should not try. What we could do is
scrub, and there is no scrub. Low likelihood, real path, and entirely outside our
control once written.

**Unlisted lapse links go to two third parties.** `lapseLinksFromJournals`
(`lib/lapse-links.ts:4-26`) emits `playbackUrl` from `lapseEvidence` verbatim,
or synthesises `https://lapse.hackclub.com/timelapse/<id>`. Those links are
written to the ops Airtable table (`lib/unified.ts:418-421`) and into the Ari
payload (`lib/ari.ts:220`). R7 is that "unlisted lapses should only be seen by
ysws staff, not the public". Grepping the tree for `unlisted`, `isPublic` and
`visibility` across `.ts` returns nothing in the Lapse path. There is no field on
the evidence we read that says whether a lapse is unlisted, so the code cannot
make the distinction, but it also does not try and nothing records that it was
asked to.

**The passport recipient mirror exports city and country in cleartext.**
`lib/airtable-sync.ts:453-475` mirrors `PassportRecipient.email`, `.name`,
`.city` and `.country`. `PII_COLUMNS.Recipients` at `:33` is
`["email", "name"]`, so when `AIRTABLE_MIRROR_PII` is off, `enabledMirrorTables`
(`:589-609`) drops `email` and `name` and keeps `city` and `country`. Worked
example: with the mirror configured and the flag off, every passport recipient's
home city and country is written to the program's own Airtable base in cleartext,
while their name and email are withheld. That is the mirror reading
`PII_COLUMNS` as a complete list when it is a partial one. CONTEXT.md R6 and its
correction treat addresses as Confidential and note that `PassportRecipient` was
the flow that got envelope encryption at rest, so the coarse half of that data is
the half that is still out there.

Two things bound this. `OPEN_QUESTIONS.md:295` records that the mirror is not
currently configured, and `.env.example:69` defaults `AIRTABLE_MIRROR_PII` to
false. So it is latent, not live. It becomes live the moment someone sets
`AIRTABLE_MIRROR_PII=true`, and that base is the one whose automation forwards to
the bridge server that CONTEXT.md says I cannot audit.

**`unifiedError` and the audit log.** `fail()` writes `error.slice(0, 2000)` to
`Submission.unifiedError` (`:489`), which is rendered on the maker's own project
page (`app/(site)/me/noticeModel.ts:98-103`) and in the admin project view
(`app/(admin)/admin/projects/[id]/page.tsx:286-288`). The same string goes into
`auditLog`'s `afterValue.error` and `description`
(`app/actions/admin-projects.ts:287-291`). Those errors embed the maker's own raw
URLs: `checkProjectUrl` puts the full submitted URL in the message (`:60`, `:64`,
`:69`), and `checkScreenshotUpload` puts the full screenshot URL in the message
(`:165`, `:171`, `:199`), which contains their `Project` user id in the path.
Both are the maker's own values, so this is the maker seeing their own data, not
a cross-user leak. Worth knowing that the string is copied twice, into a column
on the submission and into an audit row, before anyone decides the messages are
too verbose.

**The minor.** `FINDINGS.md` 2a and `docs/HOURS-POLICY.md` both cover it. The
new angle from this pass is finding 1: the record is not sitting behind our
validation, it is sitting in front of an automation that runs none of it, so
"one automation run away" is the accurate description rather than a conservative
one. The app's own push would also accept this maker, because a 16-year-old passes
both the minimum of 13 and the under-18 gate. That is what the published
guidelines describe. I am not calling it a defect. I am calling it the reason
finding 1 is first.

---

## 12. Reputation: what reads as generated

R12, from `CONTEXT.md:176-184`: "there seems to be an implicit and unintentional
promotion of AI slop", and a vibecoded bot shipped without attribution. This is
not a financial fine, but it is in scope and it is measurable.

**The no-comments rule is broken in 48 files.** `CODE_STYLE.md:9` says `.ts`,
`.tsx` and `.css` files carry no comments, not fewer, none. Grepping `lib`,
`app`, `components` and `scripts` for lines starting with `//`, `/*` or `*`
returns 48 files. `lib/unified.ts` itself is clean, which is the right outcome,
but `app/actions/me.ts:141-145` and `:153-163`, `app/actions/submissions.ts:100`
and `:113-115` and `:140`, and `app/actions/admin-projects.ts:297-300` and
`:309-316` all carry multi-line explanations of why a rule holds. The house rule
says a decision goes in a Markdown file and gets linked from the commit. Several
of these paragraphs read like they were moved out of `DECISIONS.md` and left
behind.

**Em dashes in maker-facing copy.** `CODE_STYLE.md:26-28` bans them everywhere
including user-facing copy. `lib/unified.ts:530` and `:537` put one inside the
string that becomes `unifiedError` and is shown to the maker. `lib/ari.ts:119`
has one in an error message. `lib/services/admin-attention.ts:15`, `:61`, `:86`,
`:123` and `:132` have five, all of them strings a maker reads.
`lib/email/templates.ts:8` has one in a subject line.

**A recurring rhetorical shape.** Several of those blocks cite a numbered rule
inline and then explain the reasoning in the next sentence, for example
"recorded for admins, never used to block: a feed outage or false positive must
not stop a legitimate submission" at `app/actions/submissions.ts:113-115`. That
sentence is also now wrong, since `doubleDipYsws` blocks the push at
`lib/unified.ts:380`. A comment that asserts a reason and is then falsified by
the code next to it is worse than no comment, because it is the kind of thing a
reader skips. `lib/unified.ts:380` reading a value that `submissions.ts:113-115`
says was "never used to block" is a real documentation defect, and it is in the
duplicate gate that verdict #1 rides on.

---

## A fine today, not a theoretical one

1. **`Override Hours Spent` is absent on the one live record.** `FINDINGS.md` 2
   and `docs/HOURS-POLICY.md`. Verdict #8. This is not a code path that might
   fire, it is a field that is already empty on a row that already exists in the
   ops table.
2. **That row carries a home address, a date of birth and a full name for
   someone who is 16.** `FINDINGS.md` 2a. Not a code defect, but it is PII in a
   third-party-bound system today, and finding 1 is why it is one automation run
   away rather than safely stuck.
3. **The 48 comment-bearing files and the em dashes in maker-facing strings.**
   R12. Live, visible to anyone who opens the repo, and the kind of thing
   `xvcf` and `exd` are pointing at specifically.

Everything below that line is a path that fires on the next push.

## The single biggest remaining risk

Finding 1, and it is bigger than it looks on its own. Two write paths into one
table, one of them unhardened and outside this repository. Our path cannot see
what the other one forwards, and cannot see rows it did not write. The only
thing standing between that and a `Rejected` duplicate is the check in finding 4,
which is a URL comparison against a 12-hour cache that is written at submission
time and never refreshed at push time, and which returns "no match" whenever
ships.hackclub.com is unhappy.

Put the three together and the concrete loss is: a maker submits on Monday, a
second program approves the same repo on Tuesday, and our push on Tuesday evening
reads a stale null and writes a second Unified entry. Verdict #1 is `Rejected`,
and the rejection lands on the program's record, not on the maker's project.

If you fix one thing, fix the freshness, not the comparison. Re-running
`findDoubleDip` at push time with the cache bypassed, and treating an unreachable
feed as "cannot prove there is no duplicate, so refuse" rather than "no match",
closes most of the window. The `[]`-means-no-match behaviour is already written
up in `SECURITY_AUDIT_OWASP_2025.md:277` and was not fixed then because it only
mattered to an admin panel. It matters differently now.

Finding 3 is second, and it is the one that costs money rather than standing,
because a wedged claim is a project that never gets paid for and an operator who
cannot work out why.

## What I could not determine, and why

- **Whether Airtable 422s a POST when it cannot fetch the attachment, or stores
  the fetched body.** This decides whether findings 2 and 7 are a cancelled push
  or a fine. It needs a live POST against the ops table, which I am not
  authorised to make.
- **Whether production sets `R2_PUBLIC_URL`.** Finding 2 is either the second
  worst problem in this document or a non-issue. `.env.example:98` ships it empty
  and the fallback in `lib/r2-public-url.ts:5-7` is the derived form, but the
  example file is not the deployment.
- **Whether the live Airtable automation is still the unhardened version.**
  `AIRTABLE_SCRIPT_DRIFT.md:69-71` asserts it and `OPEN_QUESTIONS.md` does not
  correct it, but the automation is not in this repository and reading it needs
  Airtable base access.
- **What HCA actually sends for `birthdate`.** A bare date, or a datetime with
  an offset. The offset case in finding 9 is reachable but I cannot show it is
  reachable in production. The `...T00:00:00Z` shape in every test is one
  possibility, not a verified one.
- **The field types in the ops base**, which decides finding 10. Q10 recorded the
  schema read but listed names, not types.
- **Whether a Unified spot-checker treats a whitespace-padded value as blank**,
  and whether the base's fields have Airtable's `trimWhitespace` enabled. Finding
  8 needs both.
- **Whether the mirror base's automation still forwards to the bridge server.**
  CONTEXT.md says the bridge is gone from this repo. Finding 11's recipient row
  depends on which base it is and where that base goes.
- **Whether an unlisted lapse can be distinguished from a listed one** in
  `lapseEvidence`. There is no field for it in what we read, so I could not
  assess R7 compliance, only the absence of an attempt.
- **Whether Airtable's PATCH semantics leave omitted fields alone**, which is
  what finding 4's last paragraph assumes. A PATCH normally updates only the keys
  present, so `Address (Line 2)`, the `Justification - ...` fields, `GitHub
  Username` and `How did you hear about this?` are omitted when blank
  (`lib/unified.ts:399`, `:409-428`) and would keep whatever the previous push
  wrote. Worth knowing before anyone implements option 2 in
  `docs/HOURS-POLICY.md`, because a re-push would then overwrite a human's
  override rather than preserving it.