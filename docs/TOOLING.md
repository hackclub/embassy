# Tooling

Working recipes for the tools in this run, including the traps. Everything here
was found by hitting the failure, so read it before you start rather than after.

Nothing in this file is a guess. If something here does not work, say so in
`docs/AGENT-NOTES.md` so the next agent does not trust it either.

---

## Sharing findings with other agents

You are not alone in this repo. If you find something another agent needs, or
you need something only they can answer, put it in `docs/AGENT-NOTES.md`.

Read it when you start. Append to it when you finish. Keep it short and factual:
what you found, which file, and what you did about it. It is a channel between
agents, not a report to me.

If you are waiting on something and cannot proceed, write that in the notes rather
than idling. Another agent may be able to answer it.

---

## Slack MCP

### Sending a message takes `message`, not `text`

This is the single most common mistake. `text` fails with
`Invalid arguments for tool: Missing key: message`.

```js
await tools.slack.slack_send_message({
  channel_id: "C0BQY00C7HT",
  message: "the text goes here",
});
```

`channel_id` for the reporting channel is `C0BQY00C7HT`, which is `#us-east-1`.

**Do not post to Slack unless a task explicitly says to.** Most tasks here are
read-only research. Other YSWS programs should not know we are studying them.

### There is no `slack_conversations_history`

It does not exist. The tool you want is `tools.slack.slack_read_channel`, with
`channel_id` and `limit`. There are 27 Slack tools; call `search` if you are
unsure of a name rather than guessing.

### Search results are formatted text, not structured data

`slack_search_public_and_private` returns a JSON string whose `results` field
holds a formatted blob per hit:

```
### Result 1 of 20
Channel: #beest-help (ID: C0AQ4T1CWH2)
From: Rishaan Sharma (ID: U08TRR1KEMD)
Time: 2026-08-01 23:33:33 IST
Message_ts: 1785607413.192209
Permalink: [link](...)
Text:
I can override, but then those extra hours can't be submitted...
```

Parse it with regexes rather than expecting fields:

```js
const t = typeof r === "string" ? r : JSON.stringify(r);
const blocks = t.split(/### Result/).slice(1).map(b => {
  const ch = (b.match(/Channel: (#\S+)/) || [])[1];
  const tx = (b.match(/Text: \n?([\s\S]{0,300})/) || [])[1] || "";
  return `${ch}: ${tx.replace(/\s+/g, " ").trim()}`;
});
```

A search for a quoted phrase often returns nothing. Slack search does not handle
quotes the way you expect. Search fewer, better words and filter yourself.

Beware of false friends: searching "Override Hours Spent" returns Hackatime
hour-override workflow in `#beest-help`, which is a completely different feature
in a different system. Always check the channel before believing a hit is on
topic.

### Useful channels

| Channel | ID | What is in it |
| --- | --- | --- |
| `#us-east-1` | `C0BQY00C7HT` | Where I report to the owner |
| `#meta` | `C0188CY57PZ` | The long threads: deflations, reviews, Unified |
| `#hq-engineering` | `C05SVRTCDGV` | Guidelines, the bridge server, R5 and R8 came from here |
| `#ask-the-ysws-orgs` | | Programs asking how the handoff works |
| `#ysws`, `#snowglobe-help` | | Duplicate policy, Unified mechanics |

---

## agent-browser

### Always set a named session. This is not optional.

The default unnamed session is a single shared browser. Every agent on this
machine uses it. If you use it you will hijack another agent's page, or navigate
away from something they were reading.

```bash
export AGENT_BROWSER_SESSION="$(agent-browser session id --scope worktree --prefix yourprefix)"
```

Read the real guide before your first command:

```bash
agent-browser skills get core
```

**Always `agent-browser close` when you finish.** Eleven browsers left running is
how you overheat a laptop.

### Reading a page that will not render

GitBook hosts are client-rendered, so `snapshot -i` returns nothing. Go straight
for the text:

```bash
agent-browser eval "document.body.innerText.slice(0,3000)"
agent-browser eval "document.title + ' | ' + location.href"
```

### The YSWS guidelines are behind auth

`hackclub.gitbook.io/ysws-project-submission-guidelines` returns
`"Authentication missing to access this content"` on an incognito headless
browser. `webfetch` on any deep path returns 401. `llms.txt` and `llms-full.txt`
are also 401. There is no logged-in Chromium session available in this
environment.

An earlier read in this run did get in, using a session that has since been
closed. The passages it recovered are quoted in `CONTEXT.md` R2, R14, R15 and R17.
**Cite those as an earlier read, not as something you verified.** Do not claim to
have read the guidelines if you did not.

---

## The public Unified database

This is the best verification tool in the run and almost nobody knows about it.

```
https://ships.hackclub.com/api/v1/ysws_entries
```

Public, no auth, no PII. Returns every approved entry in Unified, about 8405 of
them, as a flat JSON array. Record shape:

```json
{
  "id": "rectammrO1NHWQSva",
  "ysws": "Sunbeam",
  "approved_at": 1789689600,
  "code_url": "https://github.com/...",
  "demo_url": "...",
  "description": "...",
  "github_username": "...",
  "hours": 12,
  "screenshot_url": "...",
  "country": "United States",
  "display_name": "...",
  "slack_id": "...",
  "archived_demo": null,
  "archived_repo": null
}
```

Use it to answer "did our project actually reach Unified", which no local
database can tell you. It is read-only and public, so it is safe to hit.

Checked on 2026-10-05: 8405 entries, and **zero** matching our program. So the
one record we pushed has never been forwarded. `docs/HOURS-POLICY.md` has the
details.

---

## Airtable, read only

Credentials are in `.env`: `UNIFIED_AIRTABLE_API_KEY`,
`UNIFIED_AIRTABLE_BASE_ID`, `UNIFIED_SUBMISSIONS_TABLE_ID`.

```bash
set -a; . ./.env; set +a
curl -sS "https://api.airtable.com/v0/$BASE/$TABLE/recXXX" \
  -H "Authorization: Bearer $KEY"
curl -sS "https://api.airtable.com/v0/meta/bases/$BASE/tables" \
  -H "Authorization: Bearer $KEY"
```

`curl "…?pageSize=100"` returns an `offset` when there are more pages. Keep
following it or you will silently see a partial table.

**Read only unless a task explicitly says otherwise.** No creates, no updates, no
deletes, no field edits.

Base `appHfb…` holds three tables: `YSWS Project Submission`,
`YSWS Config`, and `Sponsor Config`. The config tables are one record each and
tell you whether the program is set up downstream at all.

The Airtable API returns only fields that have a value. A missing key in the
response means blank or unset, not that the column does not exist. To check
whether a column exists, read the metadata endpoint, not the record.

---

## Prisma, and the database reset

`nix develop` supplies the engines, which are otherwise missing on this Nix
machine:

```bash
nix develop --command bash -c '...'
```

**The flake's `shellHook` hardcodes a placeholder `DATABASE_URL`**
(`postgresql://whoami:whoami@localhost:5566/whoami`). It is not the real
database. If you run any Prisma command inside `nix develop` without overriding
it, you will target the wrong database. Export the real one from `.env` first.

Prisma also refuses destructive migrate commands from an AI agent unless
`PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION` is set to the exact text of the
user's consent. That is a real gate, not a formality.

`bunx prisma` must run with `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1` on this
machine. The flake defines `db:reset` and friends as aliases that set it.

**Do not run any database command that writes unless your task says so.** The
data is real and a dump exists at `/tmp/opencode/pre-reset/dump.sql`.

---

## Tests

The authoritative command, which CI uses:

```
bun test --timeout 20000
```

with three suites run separately first, because `mock.module` is process-global
in Bun:

```
bun test --timeout 20000 lib/ari-submission.test.ts
bun test --timeout 20000 lib/submission-accounting.test.ts
bun test --timeout 20000 lib/journal-time.test.ts
```

then the main run with those three ignored via `--path-ignore-patterns`.

A bare `bun test` manufactures phantom failures. Two are known and documented in
`CONTEXT.md` section 7. If you see one of those, you ran it wrong.

**The timeout must be a CLI flag.** `bunfig.toml`'s `[test] timeout` is silently
ignored in Bun 1.4.2.

Three tests fail on this machine and always have: the `sharp` suites cannot load
`libstdc++.so.6`. That is the local Nix environment, not a code defect.

---

## Auth: how sign-in actually works here, and three traps

Verified in a real browser on 2026-10-06, not inferred.

### The route that works is a POST, not a GET

NextAuth's own sign-in page renders a form whose action is:

```html
<form action="http://localhost:3000/api/auth/signin/hackclub" method="post">
  <input name="csrfToken" type="hidden">
  <input name="callbackUrl" type="hidden">
</form>
```

The provider is in the path and the method is POST. That matters:

- `GET /api/auth/signin/hackclub` returns **500** with
  `UnknownAction: Unsupported action` in the log.
- `POST /api/auth/signin/hackclub` with `csrfToken` and `callbackUrl` redirects
  straight to `auth.hackclub.com` with a correct PKCE challenge.
- `POST /api/auth/signin` (no provider in the path) **302s back to itself**, which
  is the middleman page and, if a client follows it in a loop, a redirect loop.

So: never navigate to the provider path with a GET, and never POST to the bare
signin path expecting it to start a flow. `usePopupSignIn` posts the form into the
popup window instead, which is why "Start now" now opens HCA directly.

### Single provider, so the chooser is skipped

Only `hackclub` is configured, so the Auth.js chooser at
`/api/auth/signin` ("Sign in with Hack Club" button) is pure friction.
`pages.signIn` in `auth.ts` points at `/auth/signin` instead, which calls
`signIn("hackclub")` on mount and lands straight on `auth.hackclub.com`:

- `proxy.ts` redirects unauthenticated requests to `/auth/signin` (and
  allowlists it as public, so it never redirect-loops on itself).
- `usePopupSignIn`'s popup-blocked / failure fallback goes to `/auth/signin`
  rather than the bare `/api/auth/signin` chooser.
- GETing `/api/auth/signin/hackclub` directly is still a 500
  (`UnknownAction`) — the POST + csrfToken must come from `signIn()`, which
  is what the custom page does.

### One dev server, and it must match AUTH_URL

A redirect loop on `/admin` or on sign-in is almost always this. Next.js picks
3001 when 3000 is taken, `AUTH_URL` stays pinned to 3000, the cookie is set for a
different origin than the browser is on, and Auth.js loops.

Check before debugging anything else:

```bash
ss -lptn | grep -E ':300[0-9]'      # more than one line means two servers
grep '^AUTH_URL=' .env               # must match the port you actually load
```

`bun run dev` is `next dev -H localhost`, which binds one stack only. If the
browser resolves `localhost` to the other family, the connection simply fails.
Pass an explicit host when it matters: `bun run dev -p 3000`.

### The auth endpoints rate limit, and debugging trips it

`/api/auth/signin` and its siblings return **429** after a handful of requests, so a
loop caused by something else looks like a rate limit once you start probing. Wait
it out rather than concluding the provider is broken.

### The chain that works end to end

1. `/admin` redirects to `/auth/signin?callbackUrl=/admin`, which forwards
   straight to `auth.hackclub.com` (no chooser click).
2. Posting that form, or posting directly to the provider path, goes to
   `auth.hackclub.com` with `redirect_uri` back at `/api/auth/callback/hackclub`.
3. HCA asks the human to sign in. In a fresh browser profile it shows the email
   step and prefills nothing useful, so it looks like a loop but is just HCA
   waiting for a person.
4. `/api/auth/popup-close` posts a message to the opener, which closes the popup
   and routes to the callback destination.

---

## Reading production logs and env with the orchard MCP

The Railway-looking dashboard in the earlier report is Orchard. The MCP exposes it,
and it is the only way to see what production actually has. Useful, with the
permissions that come with the token you are holding:

| Need | Tool |
| --- | --- |
| which app is live | `list_projects`, then `list_deployments` |
| which host serves it | `list_deployments`, read `ingresses[].host` |
| why is it broken | `get_deployment_logs` |
| what env does it have | `get_env_vars` |
| grouped errors | `list_deployment_errors` |

The `main` deployment of project `whoami` is the Embassy app
(`githubRepo: https://github.com/hackclub/embassy`) and serves
`embassy.hackclub.com`. The project name is misleading, do not go looking for a
project called embassy.

`get_env_vars` returns secret values. Do not paste them anywhere. Parse the URL
and print only scheme and hostname, which is what any diagnosis here actually
needs.

## An error tracker titles on the first line of a message

This is why `Invalid environment:` appeared with nothing after it, 18 times over
19 days, telling nobody anything. `assertEnv` built a multi-line message, Sentry
took the first line as the issue title, and every issue collapsed into one
unreadable string. `envFailureMessage` in `lib/env.ts` now joins issues with
`" | "` and a test pins the single-line property, because the readable version is
the only version anyone acts on.

Always think about what the first line of an error says. If a thrown message is
built for a human reading a log, it has to survive being truncated.

## The transport checks treated in-cluster DNS as the public internet

`DATABASE_URL` and `REDIS_URL` both demand TLS when the host is not loopback. In
production they point at Kubernetes service names, which are private network hops
inside the cluster where the managed Postgres has no TLS listener at all. So the
check fired on every boot, and the only way to silence it would have been to add
`sslmode=require` and break the connection. The check is wrong, not the
configuration. `isPrivateHost` now recognises `.svc`, `.svc.cluster.local`,
`.cluster.local`, `.internal`, `.local` and single-label service names.

The second half of that took longer to find. `REDIS_URL` in production has **no
scheme at all**, just `host:port`. Given that to `new URL()`, the string parses as
the protocol and `hostname` comes back empty, so `isPrivateHost` could not see the
host it was examining and the check fired anyway. `hostnameOf` normalises a bare
authority before parsing.

Note that `new URL()` does populate `hostname` for a `redis://` URL with its
scheme intact, despite `redis` not being a special scheme. So the parsing was only
wrong for the scheme-less form.

Both directions are pinned by tests, because the failure mode is silent and the
danger is a check that can be silenced by a hostname. A host like
`db.svc.cluster.local.evil.example` still trips it, `cache.example.local.attacker.net`
still trips it, a scheme-less public Redis still trips it, and a value that cannot be
parsed at all is treated as unknown, which means flagged.

## A validation error at startup is an outage, not a warning

Next 16 will not serve a request if `instrumentation.ts` throws. `assertEnv` calls
`validateEnv`, so every failed check means every route returns 500. The pod is
healthy, uptime is unbroken and the health check is green, because none of those
exercise a request. Do not read a startup validation error as noise.

## The flag and its guard must answer the same question

`FEATURE_RECIPIENT` is asked twice by two different readers, and they disagreed.
`lib/flags.ts` treats unset as enabled, because that is the documented default.
The guard in `lib/env.ts` read the raw variable, where unset is false. So in the
default configuration, where the flag is not set at all, the app wrote recipient PII
and the guard never demanded `PII_ENCRYPTION_KEY`. The check was inert exactly when
it was needed. It calls `recipientDetailsEnabled` now, so there is one answer.
