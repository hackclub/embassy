# RESEARCH-HACKATIME-RANGES.md: can Hackatime give us per-project date ranges

Surveyed 2026-10-06. Read-only. No source file changed, no Slack message sent,
no authenticated Hackatime call made.

## The short answer

**Yes.** Hackatime returns a first-seen and a last-seen timestamp per project,
and we can already get one half of the range from a call we make today.

| What | Where it comes from | Status |
| --- | --- | --- |
| Project **end** date | `most_recent_heartbeat`, already in the response from `/api/v1/authenticated/projects`, which `fetchTrackedTime` already calls | available today, unused |
| Project **start** date | `first_heartbeat` from `GET /api/v1/users/<uid>/projects/details` | one extra call per push |
| Daily per-project totals | `GET /api/hackatime/v1/users/current/summaries?project=<name>` | exists, one call per project, 366 day cap |

There is no `created_at` for a Hackatime project anywhere in the public API. The
project's own row in Hackatime's `project_repo_mappings` table has a
`created_at`, but it is not exposed on any endpoint, and it is the date the
maker typed the name in, not the date they started working.

So option 1 works, and the recommendation is to do it.

---

## A. The Hackatime API

### A1. What we call today

`lib/hackatime.ts` holds five URLs. The relevant ones:

| Constant | URL | Auth |
| --- | --- | --- |
| `projectsUrl` | `https://hackatime.hackclub.com/api/v1/authenticated/projects` | `Bearer <maker OAuth token>` |
| `statsUrl` | `https://hackatime.hackclub.com/api/v1/users/{username}/stats` | `Bearer <maker OAuth token>` |

`fetchProjects` and `fetchTrackedTime` both hit `projectsUrl`.
`getSingleProjectStats` hits `statsUrl` once per project name.

Note the host. `hackatime.com` does not resolve from this machine at all
(`Could not resolve host`). The live host is `hackatime.hackclub.com`, which is
what the code already uses.

### A2. `/api/v1/authenticated/projects` already carries the end date

Read from `app/controllers/api/v1/authenticated/projects_controller.rb` in
`hackclub/hackatime` at commit `a0e50bb` (2026-10-04):

```ruby
projects = project_stats_query.project_details.map do |project|
  {
    name: project[:name],
    total_seconds: project[:total_seconds],
    most_recent_heartbeat: project[:most_recent_heartbeat],
    languages: project[:languages],
    archived: project[:archived]
  }
end
```

`most_recent_heartbeat` is present. `fetchTrackedTime` reads only
`total_seconds` and `archived` and drops the rest.

The published OpenAPI document for that path, fetched live from
`https://hackatime.hackclub.com/api-docs/v1/swagger.yaml` on 2026-10-06, lists
`most_recent_heartbeat` as `string / date_time / nullable`, example
`2024-03-20T15:30:00Z`, and nothing else date-shaped. There is no
`first_heartbeat` on this endpoint.

**Consequence: the end of each project's range costs zero extra requests.**

### A3. `/api/v1/users/<username>/projects/details` carries both ends

This is the route that answers the question.

Route, from `config/routes.rb`:

```ruby
get "users/:username/projects", to: "stats#user_projects"
get "users/:username/project/:project_name", to: "stats#user_project"
get "users/:username/projects/details", to: "stats#user_projects_details"
```

Response shape, from the live OpenAPI document at the same URL. Each element of
`projects`:

```json
{
  "name": "hackatime",
  "total_seconds": 14820.5,
  "languages": ["Ruby", "Svelte", "TypeScript"],
  "repo_url": "https://github.com/hackclub/hackatime",
  "total_heartbeats": 482,
  "first_heartbeat": "2024-03-20T15:30:00Z",
  "last_heartbeat": "2024-06-06T18:45:00Z",
  "most_recent_heartbeat": "2024-06-06T18:45:00Z",
  "archived": false
}
```

`last_heartbeat` and `most_recent_heartbeat` are the same value. All three are
nullable ISO 8601 UTC strings, produced by
`ProjectStatsQuery#build_project_row`, which calls
`Time.at(value.to_f).utc.strftime("%Y-%m-%dT%H:%M:%SZ")`.

The underlying data is a single SQL aggregation per project,
`DashboardData::Snapshots.project_details_snapshot`, computing
`MIN(time) AS first_heartbeat` and `MAX(time) AS last_heartbeat` over
heartbeats with valid timestamps in the requested window. That is the first and
last day with a non-zero total, which is the derivation the task guessed at,
except Hackatime does it for us.

`/api/v1/users/<username>/project/:project_name` returns the same object for a
single project. Prefer the plural form, one call covers every claimed project.

### A4. Three things to get right when calling it

**Pass `start` and `end`, or you get a one-year-old answer.**
`ProjectStatsQuery` defaults to `default_stats_start: 1.year.ago` and
`default_stats_end: Time.current`. The query only looks at heartbeats inside
that window, so a project that started in 2024 reports a `first_heartbeat` one
year ago if you ask with no parameters. `stats_start_time` reads
`start` or `start_date`, and `stats_end_time` reads `end` or `end_date`.

**Archived projects are excluded by default.** `user_projects_details` calls
`project_stats_query` with `include_archived` defaulting to false. That matches
`IGNORED_PROJECTS` handling in our code, so nothing changes there.

**`rollup_eligible?` is false on this route.** The cached `DashboardRollup`
table is only consulted when `default_stats_start` is zero, and the public route
uses `1.year.ago`. So this is always a live aggregation, never a stale rollup.

The exact call, given `uid` is `submission.hackatimeSourceUid` and `names` is
`submission.hackatimeSourceProjects`:

```
GET https://hackatime.hackclub.com/api/v1/users/{uid}/projects/details
    ?projects={urlencoded comma-joined names}
    &start={ISO 8601}
    &end={ISO 8601}
Authorization: Bearer {the maker's stored token}
```

`uid` is a numeric Hackatime user id. `User.lookup_by_identifier` handles a
numeric id, a username, a Slack UID or an HCA id, and prefers the numeric
match, so passing the id we already store is fine.

### A5. Auth model, confirmed from the code and from their own tests

`set_user` in `Api::V1::StatsController` calls
`api_user_from_credentials(oauth_scopes: ["read"])`, which accepts a Doorkeeper
bearer token whose scopes include `read`. Our stored token has scope
`profile read`, which includes it.

The privacy gate is `ensure_public_stats_allowed!`:

```ruby
return if @user.allow_public_stats_lookup
return if current_user == @user || @api_caller_user == @user
render_forbidden("user has disabled public stats")
```

So an anonymous caller only works if the maker left public stats on, but our
own request with the maker's own token works either way. That is not my
reading of the source alone: their test
`test/controllers/api/v1/stats_controller_test.rb`, "private read endpoints
allow owner via OAuth token", creates a user with
`allow_public_stats_lookup: false`, mints a `profile read` token for them, and
asserts `:success` on all three of `/heartbeats/spans`, `/project/:name` and
`/projects/details`. Same token shape we hold.

The OpenAPI document lists the path's security as `- {}`, `- Bearer: []`,
`- ApiKeyAuth: []`, meaning anonymous, bearer user API key, or `?api_key=`.

`scope read` is a documented OAuth scope: "Read coding activity data".

### A6. Rate limits

From `config/initializers/rack_attack.rb` on `main`:

| Rule | Limit | Keyed on |
| --- | --- | --- |
| general | 300 per minute | the OAuth user for `/api/v1/authenticated/*`, otherwise the client IP |
| api requests | 10000 per hour | client IP, for any path starting `/api/` |
| block non-cloudflare | blocklist | any request not arriving via Cloudflare |

The `oauth_user_id` helper only matches paths beginning
`/api/v1/authenticated/`, so a call to `/api/v1/users/<uid>/projects/details` is
keyed on our server's IP, not on the maker's user id. Worth knowing, because it
means all makers share one bucket.

Two caveats on the limits. First, the same file sets
`Rack::Attack.enabled = false` on line 4 and never sets it back to true, so as
committed on `main`, the middleware short-circuits and none of these rules fire,
including the Cloudflare blocklist. That reads more like a mistake than a
decision, and I cannot see the deployed configuration, so treat the numbers
above as the intended limits rather than the enforced ones. Second, one
additional GET per push is three orders of magnitude below 10000 per hour
regardless of which reading is right.

### A7. The web UI

`hackatime.com` does not resolve from here. On `hackatime.hackclub.com` the
routes are `/my/projects` (needs a session) and `/@<username>/project/<name>`
for a shared project.

The project page renders one date, and it is the same `first_heartbeat`:

```ruby
first_heartbeat = hb.minimum(:time)
since_date = first_heartbeat ? Time.at(first_heartbeat).to_date.strftime("%-m/%-d/%Y") : nil
```

in both `app/controllers/profiles_controller.rb:52` and
`app/controllers/my/project_repo_mappings_controller.rb:50`, shown in the UI as
`Since 7/20/2026`. So no, the UI does not show a range, only a start date, and
it does not show one at all unless the maker shared the project publicly or is
logged in.

Worth noting the format match. Hackatime renders that date as `%-m/%-d/%Y`,
which produces exactly `7/20/2026`, the format the Airtable column description
uses in its example. Same convention, so we can copy it.

I opened `https://hackatime.hackclub.com/api-docs` in a browser to check the
rendered docs. The page is client-rendered and the rendered DOM did not include
the Stats section, so the shape above comes from the swagger YAML served at
`/api-docs/v1/swagger.yaml` and from the source, not from the page.

### A8. The other derivation route, for completeness

`GET /api/hackatime/v1/users/current/summaries?project=<name>&start=YYYY-MM-DD&end=YYYY-MM-DD`
returns daily summaries, and each day carries a `projects` breakdown with
`total_seconds` per project. That is the "daily totals" route in the task
description, and a range is derivable as the first and last day with a positive
total. It is worse for us: one call per project rather than one for all,
`MAX_SUMMARY_DAYS` is 366 so it needs chunking for an older project, and it
returns days rather than timestamps. `projects/details` does the same job in one
call. Not worth building.

---

## B. What the other programs actually send

I read the reachable repos at their current `main`.

| Program | Writes `Justification - Hackatime Project Name(s) + Date Range(s)`? | Where the range comes from |
| --- | --- | --- |
| `hackclub/playground` | yes | its own program window, not Hackatime |
| `hackclub/3am-ysws` | no | n/a |
| `hackclub/forge` | no | n/a |
| `hackclub/fallout` | no | n/a |
| `hackclub/breadboard` | no | n/a |

**This contradicts `docs/FINDINGS.md`,** which says "Three other programs emit
per-project ranges". I could not find one. Playground is the only program of the
five that writes the column at all, and its value is not per-project.

### Playground, in detail

`app/services/airtable_fields.rb:53`:

```ruby
"Justification - Hackatime Project Name(s) + Date Range(s)" => just.hackatime_projects,
```

`app/services/justification.rb:12`:

```ruby
def hackatime_projects
  snap = snap.fetch("projects", {}).map { |name, sec| "#{name} (#{Hours.format(sec)})" }.join(", ") +
    ", #{date_range}" +
    (snap["previously_claimed_seconds"].to_i.positive? ? "; earlier ships claimed #{Hours.format(snap["previously_claimed_seconds"])}, this ship claims the time since" : "")
end
```

and the private `date_range`:

```ruby
def date_range
  snap = @ship.snapshot
  window = snap["window"] or return "all time up to #{snap["taken_at"]&.first(10)}"
  starts, ends, taken = [ window["starts_at"], window["ends_at"], snap["taken_at"] ].map { Time.zone.parse(it.to_s) }
  from, to = [ starts, [ ends, taken ].compact.min ].map { it.in_time_zone(ProgramWindow::ZONE).strftime(ProgramWindow::FORMAT) }
  "#{from} to #{to} US Eastern time"
end
```

So a playground row reads `rock-pet (3h 20m), frog-widget (7h 5m),
7/1/2026 to 10/1/2026 US Eastern time`. Per-project hours, one shared range for
the whole submission, and the range is `ProgramWindow`, a constant in their app.

Where does their per-project data come from? `app/services/hackatime.rb`:

- `Hackatime.projects` calls
  `/api/v1/authenticated/projects?start_date=...&end_date=...` and reads
  `total_seconds` plus `most_recent_heartbeat`. That is the end date, from the
  same field we already receive and ignore.
- `Hackatime.stats` calls `/api/v1/users/my/stats?features=projects&filter_by_project=...`
  for per-project totals.
- `Hackatime.spans` calls `/api/v1/users/my/heartbeats/spans?filter_by_project=...`
  for hour buckets, with a comment warning that it scans every heartbeat in the
  range, so ask for short ranges.

They never call `projects/details`. They never derive a start date per project.
Their own project snapshot is written in `app/services/shipper.rb:create_ship!`
and holds `hackatime_user_id`, `trust_level`, `projects` (name to seconds),
`tracked_seconds`, `window`, `commits`, `taken_at`. No per-project dates.

### The four that do not write it

**3AM** (`lib/ysws/fields.ts`) builds its Unified fields itself and writes
`Override Hours Spent` and `Override Hours Spent Justification`, taking the
larger-program branch of the guideline. Its `[HACKATIME]` block is:

```
Hackatime ID: <uid>
Hackatime Projects: <names, comma separated>
```

No dates. It uses `lib/ysws/client.ts` against `bridge.hackclub.com`, so
whether the bridge fills the per-field columns on the far side is not visible
from this repo.

**Forge** writes no `Justification - ` fields. It keeps its own justification
in `Optional - Override Hours Spent Justification`, and its linter
(`app/lib/justification_lint.rb`) asks the reviewer for "the hours, the entry
count, or the date range" as free prose, not as a structured per-project field.
`app/services/unified_db_service.rb` is read-only, for duplicate checking.

**Fallout** writes `ship.rb:489-490`, `Optional - Override Hours Spent` and
`Optional - Override Hours Spent Justification` from
`app/services/justification_renderer.rb`. Its template
`config/justification_template.txt` has a documented variable glossary and no
Hackatime project or date variable in it at all. Recording and journals, not
Hackatime projects.

**Breadboard** (`src/lib/ysws/unified.ts:481-488`) writes
`Optional - Override Hours Spent` and the composed justification. Its
`buildUnifiedJustificationParts` gathers hours, evidence URLs, review timeline
and reviewer identity. No Hackatime project column.

### What that means about who supplies the field

Not a maker, in these five. Playground's value is code-generated from a
program constant. The other four sidestep the field entirely by taking the
override-Justification branch, where the combined formula is not used.

So the honest reading is that the column description is a specification written
by someone, not a description of an established practice. `docs/FINDINGS.md`
should be corrected on that point. I cannot see what individual reviewers type
into other programs' own Airtable bases, so if the claim came from reading
actual Unified rows, that evidence is not something I could reproduce.

---

## C. Slack

Read-only. Channels searched: `#hackatime-help`, `#hackatime-dev`, `#ysws`,
`#ask-the-ysws-orgs`, `#archaeology`, `#felixs-den`, `#lounge`, `#meta`,
`#snowglobe-help`, plus site-wide search.

Nothing on per-project date ranges from Hackatime. What came back:

**felix, `#felixs-den` ts `1786030490.700799`**, complaining about reviewer
burden on Hackcraft:

> I have to play with a mod, and in case I don't reject it I have to explain
> commits, explain heartbeats???? I don't even have those, find date ranges, type
> over hackatime project names, tell the "hackatime id" which I don't have

"find date ranges, type over hackatime project names" reads as a reviewer doing
it by hand. felix has since said he no longer submits to Unified at all
(ts `1786030782.667619`), and he complains Ari has "absolute 0 hackatime access"
(ts `1786050858.894159`). Both are from felix about Hackcraft, one program.

**Jolly, `#archaeology` ts `1786989626.586779`**, answering a maker who asked
"what should be the hackatime range to submit in this?" (ts
`1786896173.997329`):

> from july 29 to august 31!

The program's dates, typed by the organiser. Not per project, not from
Hackatime.

**Program windows are the recurring answer.** `#macondo-help` ts
`1783789922.762339` "Macondos start before date is april 20"; `#phantom-help`
ts `1789922341.944319` "beginning on august 6th"; `#expedition-help` ts
`1790509710.437539` "It started yesterday". Makers asking "is there a start date
for them?" are consistently asking when the program started counting, not when
their project was created.

**Two operational facts worth carrying.**

- Kavyansh Khaitan, `#twisted` ts `1789902306.322329`: "hackatime's api takes
  about an hour for new projects to be reported". A project with heartbeats from
  ten minutes ago may not appear yet. Relevant to a push that happens right
  after a maker ships.
- Project archiving is excluded from API endpoints by default. 3kh0,
  `#hackatime-dev` ts `1767711249.421409`: "Archived projects do not count
  towards your overall stats and are, by default, excluded from API endpoints."
  Matches the `include_archived` default we would rely on.

**One search caveat.** Searching "Override Hours Spent" returns Hackatime
hour-override workflow in `#beest-help`, a different feature in a different
system. `docs/TOOLING.md` already warns about this. It bit me once while
searching for the column name.

---

## D. The recommendation

**Do option 1.** Query Hackatime for per-project ranges at push time. We would
not be inventing data, because Hackatime is the system of record for the hours
and these are its own first and last heartbeat timestamps.

### Why, and what it costs

Roughly 40 lines in `lib/hackatime.ts` and 10 in `lib/unified.ts`.

A new function next to `fetchTrackedTime`, taking the token, the uid and the
project names, calling `projects/details` with explicit `start` and `end` and
returning `Map<string, { first: string; last: string }>`. Then in
`buildUnifiedFields`, join the names into
`name 7/20/2026-7/22/2026` pairs.

Three details to decide, and I would decide them rather than leave them open:

1. **Which `start` to send.** `submission.hackatimeSourceStartDate` is the
   honest one, since the claim is scoped to it. `YSWS_START_DATE`
   (`lib/constants.ts:160`, default `2026-09-01`) is the same value in practice
   today, because `app/actions/submissions.ts:133` writes
   `hackatimeSourceStartDate: YSWS_START_DATE`. Either works now. Using the
   submission's own field survives the two drifting apart.

2. **Which `end`.** `new Date().toISOString()` at push time. The last heartbeat
   is the last thing that happened, so an `end` in the future is harmless and
   avoids a cache of near-identical results.

3. **Timezone.** `first_heartbeat` comes back UTC. Format in UTC and say so, or
   convert to the maker's timezone. Hackatime's own project page uses
   `Time.at(ts).to_date`, which is server-local, so there is no single right
   answer. UTC is the one we can defend without storing anything extra.

Formatting: `new Date(first).toISOString().slice(0, 10)` gives `2026-07-20`,
and the column wants `7/20/2026`. Strip the leading zeros. Hackatime's
`%-m/%-d/%Y` is the same thing.

**Latency:** one HTTP GET, in parallel with whatever the push already does.
`fetchTrackedTime` is already called during submission accounting, so if the
ranges are fetched there and cached in Redis alongside the hours, push time
does not change at all. The existing `getSingleProjectStats` already uses a
300 second Redis cache keyed on a hash of uid and project name, so the pattern
is there.

**Rate limit:** one call per push, against a documented 10000 per hour per IP.
Not a consideration. The caveat in A6 stands: the limits as committed are
disabled, and calls keyed on our IP share one bucket.

**What the value would look like.** From the two submissions we have, with
invented numbers purely to show the shape:

```
ara 9/2/2026-9/28/2026, arcane.fallout 9/14/2026-10/1/2026, button 9/20/2026-9/30/2026
```

against what we write now:

```
ara, arcane.fallout, button (tracking since 2026-09-01)
```

### Why not the other two

**Option 2, capture the range at claim time.** A schema change on
`ProjectHackatimeClaim` (currently `name` and `createdAt` only,
`prisma/schema.prisma:405`), a maker-facing input on every project claim, and a
migration backfill problem for the two submissions we already have. It also
puts the burden on the maker to supply a number the system can look up, which is
the kind of friction `#snowglobe-help` shows people do not put up with. Only
worth it if Hackatime turns out not to have the data, and it does.

**Option 3, accept the non-conforming format knowingly.** Cheap, and the current
behaviour. The cost is that spot-check #14, "reviewer justification does not
contain all required elements", and #15, "required evidence cannot be located
using the information provided", are both Needs Changes and both remove the
project from Unified. A reviewer trying to check `ara 9/2/2026-9/28/2026` can
find the project on Hackatime and confirm the dates. A reviewer handed
`ara, arcane.fallout, button (tracking since 2026-09-01)` has one date for three
projects and no end, so they cannot check anything. As `docs/FINDINGS.md` puts
it, and I agree, a fabricated date in a field whose whole purpose is to
evidence hours is worse than an honest gap. So is a real date attached to the
wrong project.

### One thing worth fixing regardless

`lib/unified.ts:411` writes this field whenever `hackatimeProjects.length > 0`.
`docs/FINDINGS.md` notes that the combined-justification formula concatenates it
unguarded, which is currently harmless because the push refuses any submission
without a Hackatime source (`lib/unified.ts:568`). If Hackatime ever fails to
answer, the natural implementation returns null, and a null range must not turn
into a bare name list. Write the field only when a range exists for every name,
and fail the push otherwise, the same way it already fails on a missing source.
A push that stops with "Hackatime did not return a date range for project X" is
recoverable. A row in Unified with a plausible wrong date is not.

---

## E. What I could not verify

- **A live authenticated response.** Every 200-shape in this document comes from
  the OpenAPI document served by the production host and from the source at
  commit `a0e50bb`, not from a call I made. I did not use anyone's Hackatime id
  or token. Unauthenticated probes with synthetic usernames returned
  `{"error":"User not found"}` 404 for every user-lookup route, which confirms
  the routes exist and the privacy gate is what answers for real users, and
  nothing more.
- **Whether the deployed `rack_attake` config matches `main`.** As committed,
  `Rack::Attack.enabled = false` disables the whole middleware, so the limits
  in A6 may not be enforced at all. I cannot see production.
- **Whether other programs, in their own Airtable bases, have reviewers typing
  per-project ranges by hand.** The five repos I read do not do it in code. If
  the claim in `docs/FINDINGS.md` came from reading actual Unified rows, I could
  not reproduce it.
- **Whether `bridge.hackclub.com` fills the per-field `Justification - ` columns
  on the far side.** 3AM uses the bridge and its repo shows only the outgoing
  payload. Nobody discusses the bridge.
- **The rendered api-docs page.** Client-rendered, and the Stats section did not
  appear in the DOM. I used the swagger YAML at `/api-docs/v1/swagger.yaml`
  instead, which is the same document the page renders.
- **`hackatime.com`.** Does not resolve from this machine. Only
  `hackatime.hackclub.com` was reachable, and that is what our code uses.
- **Per-project daily totals as a second source.** `summaries` exists and would
  work. I did not call it, because `projects/details` supersedes it and I saw no
  reason to spend the call.