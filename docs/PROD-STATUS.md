# Production: the embassy.hackclub.com outage of 2026-10-05

Resolved. Written during the incident and left in place because the shape of it is
worth remembering.

## What happened

Three faults stacked, and each one hid the next.

**The public ingress had a password on it.** `get_ingress_protection` reported
`protectionMode: "password"`, so every route on `embassy.hackclub.com` redirected
to an Orchard auth gate. A maker could not reach the sign-in flow at all. Removed:
the mode is `none` now.

**The environment guard was failing, and failing loudly.** Next 16 will not serve a
request if the instrumentation hook throws, so a validation error that looks like
startup noise was in fact a total outage. Every route returned 500. The pod was
healthy, uptime was 26 days, and the dashboard showed a green health check, because
none of those things exercise a request.

**The guard itself was wrong.** `DATABASE_URL` and `REDIS_URL` point at Kubernetes
service names, which are private hops inside the cluster where the managed Postgres
has no TLS listener at all. The check treated any non-loopback host as the public
internet and demanded TLS. The only way to have silenced it was to add
`sslmode=require` and break the database connection.

## The part that cost the most time

Fixing the guard removed the DATABASE_URL issue and left REDIS_URL still failing.
The reason was in the deployed value: `REDIS_URL` has **no scheme at all**, just
`host:port`. `new URL()` on that returns the whole string as the protocol and an
empty hostname, so the guard could not see the host it was meant to be examining and
fell through to complaining. `hostnameOf` in `lib/env.ts` now normalises a bare
authority before parsing.

That is the lesson worth keeping. A validation message that fires on a correct
configuration is worse than no validation, because it teaches everyone to ignore the
one that matters. And a check whose subject it cannot parse is not a check.

## What was not wrong, and looked wrong

The build had been broken on `main`. Next 16 validates route modules against an index
signature that permits only handlers and config, and the Ari webhook exported three
helpers, so `next build` failed while `tsc --noEmit` passed. Nothing could have been
deployed until that was fixed, and it is the reason a commit being present locally
was not the same as the fix being live.

Auto-deploy was disabled on 2026-09-17, so pushing to `main` never deploys anything.
A deploy builds from GitHub, not from the working tree. Re-enable it, or write down
why it is off.

## Two mistakes worth recording

The internal Kubernetes service hostnames were pasted into a test and two docs in a
public repository. The secret scan caught it, which is that system working as
intended. They are invented now, and the test still exercises the identical code path.

The error was reported as harmless noise before the password gate came off and turned
a redirect into a visible 500. It was never noise. A green pod proves the process is
alive, not that it serves.

## Verifying this yourself

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://embassy.hackclub.com/
curl -s https://embassy.hackclub.com/api/health
```

Public routes should be 200. `/me`, `/me/shop` and `/submit` should 307 to
`/api/auth/signin`, which is what a healthy auth boundary looks like from outside.
