# Production: the embassy.hackclub.com outage of 2026-10-05

Resolved. Three faults stacked, each hiding the next.

1. Public ingress had a password gate; all routes redirected to Orchard auth. Now `none`.
2. Env guard threw in the instrumentation hook, so Next 16 served 500 on every route.
3. Guard wrong: treated k8s service hosts as public internet and demanded TLS that breaks the DB.

Lesson: a validation that fires on a correct config is worse than none; a check
that cannot parse its subject is not a check. A green pod proves the process is
alive, not that it serves.

Verify:
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://embassy.hackclub.com/
curl -s https://embassy.hackclub.com/api/health
```

Public routes 200; `/me`, `/me/shop`, `/submit` 307 to `/api/auth/signin`.
