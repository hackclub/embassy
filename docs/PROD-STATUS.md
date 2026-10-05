# Production: what is actually broken on embassy.hackclub.com

Written 2026-10-06 overnight. Read this before touching production; two separate
problems got tangled together and only one of them is an error message.

## The deployment

The Embassy app is not a project called "embassy". It is the `main` deployment
inside the Orchard project `whoami`, namespace `ysws-whoami`, because that
project's `githubRepo` points at `https://github.com/hackclub/embassy`. Serves
`embassy.hackclub.com`.

Auto-deploy was disabled on 2026-09-17 by cloudglides, confirmed in the
deployment audit log as `deployment.autodeploy.disabled`. So pushing to `main`
does nothing. A deploy is a separate manual action, and a deploy builds from
GitHub, not from the working tree. That distinction is the whole reason a fix can
be committed and still absent from production.

## Problem 1: the env error, fixed in code but not deployed

Every boot logs:

```
Failed to prepare server Error: An error occurred while loading instrumentation hook: Invalid environment:
- DATABASE_URL points at a non-loopback host without sslmode=require
- REDIS_URL points at a non-loopback host without rediss://
```

Both are false positives. Production points at Kubernetes service names:

```
postgresql://...@pg-whoami-postgres-rw.ysws-whoami.svc.cluster.local:5432/...
redis://redis.ysws-whoami.svc.cluster.local:6379
```

Private hops inside the cluster, where the managed Postgres has no TLS listener.
Adding `sslmode=require` to silence the check would break the connection, so the
check was wrong rather than the configuration. Fixed in `3923dd4`, see
`lib/env.ts` `isPrivateHost`.

It was never an outage. The logs read `Ready in 0ms` and then the error: Next
logs a failed instrumentation hook and serves anyway. It was noise, and noise is
still worth removing because a check that cries wolf about a correct setup is one
you stop reading.

Two reasons it went unnoticed for 19 days. The Sentry title was only the first
line of a multi-line message, so the tracker read `Invalid environment:` and
nothing else. And nobody could have acted on it even if it had been legible.

## Problem 2: the public site is behind a password, and this is the one that matters

`get_ingress_protection` for ingress `835887cf-2a47-4be5-93de-51770f7699e7`
reports `protectionMode: "password"`. Every public route redirects:

```
https://embassy.hackclub.com/  ->  https://orchard.infra.hackclub.com/auth/protect?...&mode=password
```

That includes `/`, `/api/health` and `/me`. A YSWS programme site behind a shared
password cannot be used by any maker, and the sign-in flow is unreachable, so
this is a full public outage even though the pod is healthy and the dashboard
looks fine.

**This was deliberately left alone.** Removing it is a one-call change
(`set_ingress_protection` with mode `none`) but it was not made, because intent
could not be established. The deployment-scoped audit log contains no ingress
protection change, and the organisation-scoped one returns 403 for a guest. So
there is no evidence either way about whether the gate was meant to be there, and
taking a public site live without the owner confirming it is worse than leaving it
gated. If the gate was a staging measure, remove it. If it was deliberate, that
is a conversation, not a config edit.

Note the ingress also carries a `protectionBypassSecret`, which lets traffic
through without the password. That value is deliberately not recorded here.

## What to do, in order

1. Confirm whether `embassy.hackclub.com` is meant to be public. That is the only
   real blocker.
2. Push `3923dd4` and redeploy, so the env error stops. Nothing else changes for
   makers.
3. Consider re-enabling auto-deploy, or write down why it is off. Right now a
   green main does not mean a deployed main, which is a trap worth closing.

## Why the two got confused

The dashboard shows a running pod, a green health check and one recurring error.
It is natural to read the error as the outage. It is not. The error is noise from
a check that does not understand Kubernetes, and the actual outage is a redirect
that shows up as a successful 302.