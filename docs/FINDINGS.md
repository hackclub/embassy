# Findings

Running list of things found and not yet fixed. Each one is a real defect or an
open decision, verified against the code at the time it was written.

Ordered by how much it would hurt if it went wrong.

---

## 1. The credit ceiling permits a million credits in one award

`lib/helpers.ts`, `creditsForHours`

```ts
return Math.floor(Math.min(Math.max(hours, 0), MAX_REVIEWABLE_HOURS) * CREDITS_PER_HOUR);
```

`MAX_REVIEWABLE_HOURS` is `100_000` (`lib/constants.ts:172`) and
`CREDITS_PER_HOUR` is `10` (`lib/constants.ts:14`). So the clamp that exists to
stop an inflated hours figure allows `1_000_000` credits.

Where the number comes from: `app/api/webhooks/ari/route.ts:130` calls
`creditsForHours(creditedHours)`, where `creditedHours` is
`event.review.approved_hours` straight off the webhook, falling back to the
recorded Hackatime total.

Why it is not an emergency: the webhook is authenticated with the Ari SDK's
constant-time HMAC, so a maker cannot reach this. It would take a bug at Ari, or
someone holding the shared secret.

Why it is still wrong: the comment states the clamp's purpose, which is to stop
an inflated value throwing inside the Ari transaction and rolling back the
delivery receipt so Ari retries the same approval forever. A ceiling of
`100_000` does not serve that purpose either. It is high enough that it does not
bound the payout it was introduced to bound.

What I would do: pick a ceiling that means something for this program and state
the reasoning in `DECISIONS.md`. A gap year is 8760 hours, so something in the
low thousands covers a legitimate outlier with room to spare. Separately, decide
whether an hours figure above the ceiling should clamp silently or refuse the
award, because clamping silently pays the maximum for a nonsense number and
refusing leaves the submission stuck.

Not changed. `lib/helpers.ts` and `lib/constants.ts` were being edited by another
agent at the time.

---

## 2. `Override Hours Spent` ships blank, which is a fine

Live Airtable record `recWyuviR9b5hBCAD` has the field absent. Spot-check
verdict #8 is blank required fields.

The full write-up, the three options and a recommendation are in
`docs/HOURS-POLICY.md`. It needs the owner's decision because it moves money and
it contradicts a rule that was deliberately written into the code. Nothing has
been changed.

---

## 2a. The stuck record carries a minor's identifying details

`recWyuviR9b5hBCAD`, the only record in the YSWS Project Submission table.

Its date of birth puts its author at 16. The record carries a full name, a home
address and that date of birth, and its `Automation - Status` is still
`1–Pending Submission`.

Checked against Unified directly: `ships.hackclub.com/api/v1/ysws_entries`
returns 8405 entries and none of them are ours, under any program name. So the
record has not been forwarded.

**This is not a code defect.** The over-18 gate in `lib/unified.ts` refuses at 18
and above, because the Unified override applies to adults, and the minimum-age
floor is 13. A 16-year-old passes both, which matches the published guidelines,
which describe no minimum age and only an over-18 override. I read the gate to
confirm this rather than inferring it from the field name.

Why it is still worth putting at the top of the operational list: the record is
one automation run away from copying a minor's home address and date of birth
into a third-party system. And the obvious fix for finding 2 may be what releases
it, which makes the two decisions one decision.

Recorded so it is a deliberate choice rather than an accident. The full reasoning
is in `docs/HOURS-POLICY.md`.

The personal details themselves are not written down here or in any other file in
this repo.

---

## 3. Avatar fetch does not defend against DNS rebinding

`app/api/avatar/[userId]/[rev]/route.ts`

`isFetchableImageUrl` blocks literal loopback addresses, private ranges, and the
decimal, hex and octal IPv4 spellings. A hostname that resolves to `127.0.0.1`
still passes, so the check is on the name and not on where the name points.

Bounded by a four hop redirect cap, a 512 KiB response cap, and the proxy's
session gate on `/api/avatar`. The exposure is a fetch to an attacker-named host
from inside the network, not an open proxy.

Closing it properly means pinning the resolved IP to the connection or routing
through an egress proxy. Recorded as a known limitation rather than a fix,
because both are a larger change than this pass should make unasked.

---

## 4. `POST /api/uploads` compares Origin inline instead of using `isSameOrigin`

`lib/image-upload-handler.ts`

The other four POST routes were moved off an inline `Origin` comparison to
`lib/same-origin.ts`, because an inline comparison breaks behind Caddy. This one
was missed.

Not exploitable today, because the proxy gate covers it. It is a latent bug: the
day the proxy gate changes, this route behaves differently from its siblings and
nobody will remember why.

---

## 5. `/api/feedback` GET checks admin before the rate limit

`app/api/feedback/route.ts`

Every other route rate limits first, then authorises. This one does the reverse.
The effect is that unauthenticated callers get an authorisation answer instead of
a rate-limit answer, which is a small information leak about whether the endpoint
exists and is cheap to assert on.

---

## 6. `touchApiKeyLastUsed` swallows every error

`lib/ysws-context.ts`

Including a write that fails for a reason other than transient network trouble.
The effect is that `apiKeyLastUsed` silently drifts and nothing surfaces it.

---

## 7. `tests/api-auth-coverage.test.ts` carries an open `TODO(owner)`

On whether any avatar source is PII-bearing. Unowned and unresolved.

---

## Not defects, recorded so they are not rediscovered

- The single pushed Airtable record has `Override Hours Spent` absent. That is
  finding 2.
- `Override Hours Spent Justification` is absent from that record too, and that
  is expected. R17 in `CONTEXT.md` says a smaller YSWS using Airtable directly
  should leave the combined field empty and let the automation build it from the
  individual `Justification - ...` fields. Do not "fix" it.
- The YSWS guidelines are behind authentication and there is no logged-in browser
  session in this environment. Every guideline claim in these docs comes from an
  earlier read in this run, when a session existed, not from a check made during
  this pass. Logged as Q1 in `OPEN_QUESTIONS.md`.
- The database reset has not been run. It was never authorised. Data is intact and
  a dump is at `/tmp/opencode/pre-reset/dump.sql`.
