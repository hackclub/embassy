# Ari's fraud check, and why we do nothing automatic with it

Ari runs a fraud check on every ship it receives. When it finishes, it sends
us a `review.fraud` webhook. This file explains what we store, what we do not
do, and why.

## The short version

A failed fraud verdict is **recorded, audited, and raised on the admin
attention panel. It never moves money.** No credits are awarded, none are
reversed, no status changes, and no maker is notified.

## Where it sits in Ari's pipeline

This is the part that matters, and it is easy to get wrong.

Ari's ship phases are `processing → fraud_review → review → under_review →
(second_pass) → reviewed`. The fraud check runs **before** reviewers, not
after. santi confirmed this directly in `#hq-ari-embassy` (2026-07-17) when
asked "wait it goes to fraud and then goes to reviewers ?" — "yes".

The SDK's own event table is misleading here. `docs/webhooks.md` describes
`review.fraud` as "Ari finished an optional fraud check after approval", which
reads as *after* a reviewer decision. Reconciling that with the phase list, the
sensible reading is *after a first-pass decision that a program with second pass
enabled never sees*. Either way, the consequence for us is the same:

> **We cannot know, from the shape of a `review.fraud` delivery, whether our
> `review.approved` handler has already run and paid out for that submission.**

## Why we do not reverse credits automatically

The obvious automatic response to "this is fraudulent" is to take the credits
back. We do not, for two reasons.

**It can take credits from a maker who was never paid.** Because fraud runs
first, a `failed` verdict can arrive while the submission is still `SUBMITTED`
with `creditsAwarded: null`. An automatic reversal would then hit a submission
that owes us nothing, or drive the maker's balance negative. Our own
`docs/API.md` already records that `reverseSubmissionCredits` "decrements
`creditsBalance` by the full awarded amount and never clamps, so a maker can go
into debt". Adding a second caller to that function on a signal whose ordering
we cannot pin down is how that debt gets created.

**It is the wrong class of decision for a webhook.** Fraud is a judgement about
a maker, made by a third party, on evidence we cannot see. Reversing credits is
irreversible from the maker's point of view and socially expensive. The
programme's own research doc (`docs/RESEARCH-YSWS.md:583`) says submissions
showing clear signs of fraud "should not be entered into" the programme — but
deciding that a specific submission crosses the line, after money moved, is an
admin's call with the full context in front of them.

So the webhook does the reversible part and stops. Reversal stays a deliberate
admin action.

## What we store

On `Submission`:

| Column | Type | Notes |
| --- | --- | --- |
| `ariFraudVerdict` | `String?` | `"passed"` or `"failed"`. |
| `ariFraudTrustScore` | `Float?` | The **lowest** score across `checks`. Null means Ari reported no score, which is not the same as zero. |
| `ariFraudChecks` | `Json?` | One entry per identity: `slack_id`, `trust_score`, `justification`. |
| `ariFraudCheckedAt` | `DateTime?` | When we last received a verdict. |

The lowest score wins because the weakest identity is the one that determines
the verdict. Ari scores every maker and collaborator separately, and a single
low number is the thing worth surfacing.

`checks` is capped at 20 entries and each `justification` at 600 characters
before it reaches the database. Ari sends one check per collaborator, so the
list length is not something we control, and the body is not something we want
to store unbounded. `email` is **dropped**: it is PII we already hold on the
`User` row, and keeping it here would only create a second copy to scrub.

`checks` is also normalised to an empty list when it is absent or not an array.
`parseEvent` in the SDK only checks that `payload.event` is a string, so a
malformed body reaches us and a `checks.map` on `undefined` throws inside the
webhook transaction. The route would 500, Ari would retry that delivery forever,
and the queue would stall behind a payload nothing about our code can fix.
Storing a verdict with no per-identity detail is the better failure.

## The audit trail

A `failed` verdict returns a `SUBMISSION_FRAUD_FAILED` audit payload and logs at
`error`. A `passed` verdict updates the row and returns nothing, because a
clean fraud check is not news.

The audit `afterValue` records `statusAtFraudCheck` and
`creditsAwardedAtFraudCheck`, which is the whole point. It captures what was
true at the moment the verdict landed, so an admin reading the log later can
tell whether there was anything to give back — which, given the ordering
ambiguity above, is not a question the current row can answer.

This closes `docs/SECURITY-AUDIT-2.md` finding 12, "The Ari fraud verdict never
reaches the audit trail", which rated it Low severity and an alerting gap. It
was previously a `console.warn` and nothing else.

## Where an admin sees it

- **The attention panel** (`/admin`), as `ari-fraud-failed`, ranked urgent and
  second. See `docs/ADMIN-ATTENTION.md`.
- **The submission list** (`/admin/projects`), where a failed verdict is marked on
  the row so a failure is visible without opening every project.
- **The project page** (`/admin/projects/[id]`), which shows the verdict, the
  trust score, when the check ran, and one line per stored check: the Slack id
  Ari named, that identity's trust score, and its justification.

Neither surface shows the maker's email, and the panel's detail text never
includes Ari's free-text `justification` — that text is stored and audited, but
it is Ari's reasoning about a person and does not belong on a summary card. It is
shown on the project page because that page is already a per-maker investigation.

## What a human does with it

Read the fraud justification in the audit log, compare it against the
Hackatime source projects and journal evidence on the submission, and then
either dismiss it or reverse deliberately. Reversing is an explicit admin
action on the project page, and it writes its own audit row.

## Open question for Ari

Posted in `#hq-ari-embassy` on 2026-10-09 and still unanswered at the time of
writing:

1. Does `review.fraud` always arrive before `review.approved`?
2. Can it arrive after we have already acted on an approval?
3. If fraud fails, does Ari still send `review.approved`, or does it stop the
   ship?
4. How should a null `trust_score` be read?

Nothing in this implementation depends on the answers. The design is correct
whether the verdict lands before or after the approval, which is the point of
refusing to move money automatically.