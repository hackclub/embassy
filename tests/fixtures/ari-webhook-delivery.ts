import { mock } from "bun:test";
import assert from "node:assert/strict";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

type Submission = {
  id: string;
  userId: string;
  title: string;
  status: string;
  creditsAwarded: number | null;
  hackatimeHours: number | null;
  hackatimeSourceUid: string | null;
  hackatimeSourceProjects: string[];
  hackatimeSourceStartDate: string | null;
  ariSubmissionId: string | null;
  ariPhase: string | null;
  ariDecision: string | null;
  ariLastSyncAt: Date | null;
  ariApprovedHours: number | null;
  ariTechnicalFeatures: string | null;
  ariHackatimeProjects: string | null;
  ariDeflationReason: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  reviewReason: string | null;
  [key: string]: unknown;
};

type Logged = { level: string; fields: Row; message: string };

const SECRET = "fixture-secret-only";
const ARI_ID = "ari-ship-1";
const MAKER = { id: "maker", email: "maker@example.test", slackId: "U1", hackatimeUid: "ht-maker", creditsBalance: 0 };

let submissions: Submission[] = [];
let deliveries: Set<string> = new Set();
let ledger: Row[] = [];
let balance = 0;
let audits: Row[] = [];
let logs: Logged[] = [];
let pushes: string[] = [];
let consoleLines: string[] = [];

const realWarn = console.warn;
const realError = console.error;
console.warn = (...args: unknown[]) => { consoleLines.push(`warn ${args.join(" ")}`); };
console.error = (...args: unknown[]) => { consoleLines.push(`error ${args.join(" ")}`); };

function userMatches(where: Row): boolean {
  if (where.userId !== undefined) return where.userId === MAKER.id;
  if (where.user && typeof where.user === "object") {
    if (where.user.hackatimeUid !== undefined) return where.user.hackatimeUid === MAKER.hackatimeUid;
  }
  return false;
}

function matches(row: Submission, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Row[]).some((clause) => matches(row, clause));
    if (key === "AND") return (value as Row[]).every((clause) => matches(row, clause));
    if (key === "user" || key === "userId") return userMatches({ [key]: value });
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const filter = value as Row;
      if ("not" in filter) return filter.not === null ? row[key] == null : row[key] !== filter.not;
      if ("in" in filter) return (filter.in as unknown[]).includes(row[key]);
      if ("hasSome" in filter) {
        const arr = Array.isArray(row[key]) ? (row[key] as unknown[]) : [];
        return (filter.hasSome as unknown[]).some((name) => arr.includes(name));
      }
      if ("isEmpty" in filter) {
        const arr = Array.isArray(row[key]) ? (row[key] as unknown[]) : [];
        return (arr.length === 0) === filter.isEmpty;
      }
    }
    return (row[key] ?? null) === value;
  });
}

function project(row: Submission, select: Row | undefined): Row {
  if (!select) return structuredClone(row);
  const out: Row = {};
  for (const key of Object.keys(select)) out[key] = row[key] ?? null;
  return out;
}

function makeClient() {
  return {
    $queryRaw: async () => [{ id: MAKER.id }],
    ariWebhookDelivery: {
      createMany: async ({ data }: Row) => {
        const rows = Array.isArray(data) ? data : [data];
        let count = 0;
        for (const row of rows) {
          if (!deliveries.has(row.deliveryId)) {
            deliveries.add(row.deliveryId);
            count++;
          }
        }
        return { count };
      },
    },
    appSetting: { findUnique: async () => null },
    submission: {
      findUnique: async ({ where, select }: Row) => {
        const row = submissions.find((s) => matches(s, where));
        return row ? project(row, select) : null;
      },
      findFirst: async ({ where, select }: Row) => {
        const row = submissions.find((s) => matches(s, where));
        return row ? project(row, select) : null;
      },
      findMany: async ({ where }: Row) =>
        submissions.filter((row) => matches(row, where)).map((row) => structuredClone(row)),
      update: async ({ where, data }: Row) => {
        const row = submissions.find((s) => matches(s, where));
        if (!row) throw new Error("no such submission");
        Object.assign(row, data);
        return structuredClone(row);
      },
    },
    user: {
      findUnique: async () => ({ bannedAt: null, creditsBalance: balance }),
      update: async ({ data }: Row) => {
        const move = data.creditsBalance as Row;
        balance += move?.increment ?? -(move?.decrement ?? 0);
        MAKER.creditsBalance = balance;
        return { id: MAKER.id, creditsBalance: balance };
      },
    },
    creditTransaction: {
      create: async ({ data }: Row) => {
        ledger.push(data as Row);
        return data;
      },
    },
  };
}

type Store = { submissions: Submission[]; deliveries: Set<string>; ledger: Row[]; balance: number };

function snapshot(): Store {
  return {
    submissions: structuredClone(submissions),
    deliveries: new Set(deliveries),
    ledger: structuredClone(ledger),
    balance,
  };
}

function restore(saved: Store): void {
  submissions = saved.submissions;
  deliveries = saved.deliveries;
  ledger = saved.ledger;
  balance = saved.balance;
  MAKER.creditsBalance = balance;
}

async function withTransaction<T>(fn: (tx: ReturnType<typeof makeClient>) => Promise<T>): Promise<T> {
  const saved = snapshot();
  try {
    return await fn(makeClient());
  } catch (error) {
    restore(saved);
    throw error;
  }
}

const prisma = {
  ...makeClient(),
  $transaction: async <T>(fn: (tx: ReturnType<typeof makeClient>) => Promise<T>) => withTransaction(fn),
};

function logAt(level: string) {
  return (fields: Row, message: string) => {
    logs.push({ level, fields: (fields ?? {}) as Row, message });
  };
}

function loggerFor() {
  return {
    trace: logAt("trace"),
    debug: logAt("debug"),
    info: logAt("info"),
    warn: logAt("warn"),
    error: logAt("error"),
    fatal: logAt("fatal"),
  };
}

mock.module("@/lib/prisma", () => ({ prisma }));
mock.module("@/lib/audit", () => ({
  auditLog: async (params: Row) => { audits.push(params as Row); },
  auditLogSafe: async (params: Row) => { audits.push(params as Row); },
}));
mock.module("@/lib/logger", () => ({
  default: loggerFor(),
  createLogger: () => loggerFor(),
  __esModule: true,
}));
mock.module("@/lib/rate-limit", () => ({
  rateLimit: async () => ({ allowed: true, remaining: 1, resetTime: 0, totalRequests: 1 }),
  rateLimitIdentifier: async () => ({ allowed: true }),
  getRateLimitHeaders: () => ({}),
  createRateLimitResponse: () => new Response("slow down", { status: 429 }),
  RATE_LIMITS: { ariWebhook: { windowMs: 60000, maxRequests: 120, keyPrefix: "ari" } },
}));
mock.module("@/lib/unified", () => ({
  pushFinalSubmission: async (id: string) => { pushes.push(id); },
}));
// these rows carry no project; the upload rule itself is covered by the money tests
const realZine = await import("@/lib/zine");
mock.module("@/lib/zine", () => ({ ...realZine, projectHasZine: async () => true }));
mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: <T,>(fn: T) => fn,
  unstable_noStore: () => {},
}));

process.env.FEATURE_ARI = "true";
process.env.ARI_PROGRAM_ID = "fixture-program";
process.env.ARI_SIGNING_SECRET = "fixture-signing";
process.env.ARI_WEBHOOK_SECRET = SECRET;

const { Ari } = await import("@hackclub/ari");
const { POST } = await import("@/app/api/webhooks/ari/route");
const { ARI_PENDING_PHASES } = await import("@/lib/ari-phases");

function seed(overrides: Row = {}): Submission {
  const row: Submission = {
    id: "s1",
    userId: MAKER.id,
    title: "Fixture",
    status: "SUBMITTED",
    creditsAwarded: null,
    hackatimeHours: 4,
    hackatimeSourceUid: MAKER.hackatimeUid,
    hackatimeSourceProjects: ["source-1"],
    hackatimeSourceStartDate: "2026-09-01",
    hackatimeWaived: false,
    teamLeadSubmissionId: null,
    ariSubmissionId: null,
    ariPhase: null,
    ariDecision: null,
    ariLastSyncAt: null,
    ariApprovedHours: null,
    ariTechnicalFeatures: null,
    ariHackatimeProjects: null,
    ariDeflationReason: null,
    ariFraudVerdict: null,
    ariFraudTrustScore: null,
    ariFraudChecks: null,
    ariFraudCheckedAt: null,
    reviewedById: null,
    reviewedAt: null,
    reviewReason: null,
    ...overrides,
  } as Submission;
  submissions.push(row);
  return row;
}

async function post(deliveryId: string, payload: Row): Promise<Response> {
  const body = JSON.stringify(payload);
  const headers = await Ari.webhooks.generateTestHeaders(body, {
    secret: SECRET,
    delivery_id: deliveryId,
  });
  return POST(new Request("https://embassy.test/api/webhooks/ari", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  }));
}

function review(extra: Row = {}): Row {
  return {
    note_to_maker: "Reviewed",
    reviewer: null,
    justification: {},
    ...extra,
  };
}

function approved(
  deliveryId: string,
  extra: Row = {},
  externalId = "s1",
  collaborators: Row[] = [],
): Promise<Response> {
  return post(deliveryId, {
    event: "review.approved",
    decision: "approved",
    id: ARI_ID,
    external_id: externalId,
    maker: { email: MAKER.email, name: "Maker", slack_id: MAKER.slackId, hackatime_id: MAKER.hackatimeUid },
    ship: {
      title: "Fixture", description: null, track: "other", thumbnail_url: null,
      authors: [], repo_url: "https://example.test/code", demo_url: null, hackatime_projects: [],
    },
    collaborators,
    review: review(extra),
  });
}

function sendReset(deliveryId: string, event: "review.reverted" | "review.requeued"): Promise<Response> {
  return post(deliveryId, {
    event,
    decision: null,
    id: ARI_ID,
    external_id: "s1",
    maker: { email: MAKER.email, name: "Maker", slack_id: MAKER.slackId, hackatime_id: MAKER.hackatimeUid },
    ship: {
      title: "Fixture", description: null, track: "other", thumbnail_url: null,
      authors: [], repo_url: "https://example.test/code", demo_url: null, hackatime_projects: [],
    },
    collaborators: [],
    review: review(),
  });
}

function shipUpdated(deliveryId: string): Promise<Response> {
  return post(deliveryId, {
    event: "ship.updated",
    id: ARI_ID,
    external_id: "s1",
    ship: {
      title: "Fixture", description: null, track: "other", thumbnail_url: null,
      authors: [], repo_url: "https://example.test/code", demo_url: null, hackatime_projects: [],
    },
    edited_by: null,
    changes: [],
  });
}

function fraud(
  deliveryId: string,
  verdict: "passed" | "failed",
  checks: Row[] = [
    {
      email: MAKER.email,
      slack_id: MAKER.slackId,
      trust_score: 10,
      justification: null,
    },
  ],
): Promise<Response> {
  return post(deliveryId, {
    event: "review.fraud",
    decision: null,
    id: ARI_ID,
    external_id: "s1",
    maker: { email: MAKER.email, name: "Maker", slack_id: MAKER.slackId, hackatime_id: MAKER.hackatimeUid },
    ship: {
      title: "Fixture", description: null, track: "other", thumbnail_url: null,
      authors: [], repo_url: "https://example.test/code", demo_url: null, hackatime_projects: [],
    },
    collaborators: [],
    review: review(),
    fraud: { verdict, checks },
  });
}

function reset(): void {
  submissions = [];
  deliveries = new Set();
  ledger = [];
  balance = 0;
  MAKER.creditsBalance = 0;
  audits = [];
  logs = [];
  pushes = [];
  consoleLines = [];
}

function auditActions(): string[] {
  return audits.filter((row) => !String(row.action).startsWith("CREDITS_")).map((row) => String(row.action));
}

function creditActions(): string[] {
  return audits.filter((row) => String(row.action).startsWith("CREDITS_")).map((row) => String(row.action));
}

function ariAudits(): Row[] {
  return audits.filter((row) => !String(row.action).startsWith("CREDITS_"));
}

function logFor(level: string, fragment: string): Logged[] {
  return logs.filter((entry) => entry.level === level && entry.message.includes(fragment));
}

const failures: string[] = [];
async function check(name: string, run: () => Promise<void>) {
  reset();
  try {
    await run();
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

await check("an approval that cannot be applied is not recorded as delivered", async () => {
  seed({ status: "REJECTED" });
  const response = await approved("cannot-apply", { approved_hours: 4 });

  assert.equal(response.status, 503, "ari was told the delivery succeeded");
  assert.equal(deliveries.size, 0, "the receipt survived a delivery that did no work");
  assert.equal(balance, 0);
  assert.equal(submissions[0]!.creditsAwarded, null);
  assert.deepEqual(auditActions(), ["SUBMISSION_APPROVAL_NOT_PENDING"]);
  assert.deepEqual(creditActions(), []);
  assert.equal(ariAudits()[0]!.entityId, "s1");
  assert.match(String(ariAudits()[0]!.description), /REJECTED here/);
  assert.equal((ariAudits()[0]!.afterValue as Row).deliveryId, "cannot-apply");
});

await check("the log for an unapplied approval names the delivery and the submission", async () => {
  seed({ status: "REJECTED" });
  await approved("cannot-apply-logged", { approved_hours: 4 });

  const [entry] = logFor("error", "retry");
  assert.ok(entry, `no error was logged, only: ${JSON.stringify(logs.map((l) => `${l.level} ${l.message}`))}`);
  assert.equal(entry!.fields.deliveryId, "cannot-apply-logged");
  assert.equal(entry!.fields.submissionId, "s1");
  assert.equal(entry!.fields.status, "REJECTED");
});

await check("the same unapplied delivery applies once the row is awaiting review again", async () => {
  seed({ status: "REJECTED" });
  const first = await approved("retry-later", { approved_hours: 4 });
  assert.equal(first.status, 503);

  submissions[0]!.status = "SUBMITTED";
  const second = await approved("retry-later", { approved_hours: 4 });

  assert.equal(second.status, 204);
  assert.deepEqual([...deliveries], ["retry-later"]);
  assert.equal(balance, 40);
  assert.equal(submissions[0]!.status, "ACCEPTED");
  assert.deepEqual(auditActions(), ["SUBMISSION_APPROVAL_NOT_PENDING", "SUBMISSION_ACCEPTED"]);
});

await check("an approval our accounting refuses is quarantined rather than lost", async () => {
  seed({ hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null });
  const response = await approved("accounting-refusal", { approved_hours: 4 });

  assert.equal(response.status, 204, "a refused approval threw out of the handler");
  assert.deepEqual([...deliveries], ["accounting-refusal"]);
  assert.equal(balance, 0);
  assert.equal(ledger.length, 0);
  assert.equal(submissions[0]!.status, "REJECTED");
  assert.match(String(submissions[0]!.reviewReason), /original Hackatime source/);
  assert.deepEqual(auditActions(), ["SUBMISSION_APPROVAL_QUARANTINED"]);
  assert.equal((audits[0]!.afterValue as Row).deliveryId, "accounting-refusal");
  const [entry] = logFor("error", "refused by our own accounting");
  assert.ok(entry, "the refused approval left no structured error");
  assert.equal(entry!.fields.deliveryId, "accounting-refusal");
  assert.equal(entry!.fields.submissionId, "s1");
});

await check("an approval settled by the handler is delivered once and paid once", async () => {
  const row = seed();
  const first = await approved("happy", { approved_hours: 4 });
  assert.equal(first.status, 204);
  assert.equal(row.status, "ACCEPTED");
  assert.equal(row.creditsAwarded, 40);
  assert.equal(balance, 40);
  assert.deepEqual([...deliveries], ["happy"]);

  const replay = await approved("happy", { approved_hours: 4 });
  assert.equal(replay.status, 204);
  assert.equal(balance, 40);
  assert.equal(ledger.length, 1);
  assert.deepEqual(auditActions(), ["SUBMISSION_ACCEPTED"]);
  assert.deepEqual(creditActions(), ["CREDITS_AWARDED"]);
  assert.deepEqual(pushes, ["s1"]);
});

await check("an approval settles a submission Ari moved to fraud review", async () => {
  const row = seed({ status: "FRAUD_REVIEW", ariSubmissionId: ARI_ID });
  const response = await approved("fraud-review-approval", { approved_hours: 4 });

  assert.equal(response.status, 204);
  assert.equal(row.status, "ACCEPTED");
  assert.equal(row.creditsAwarded, 40);
  assert.equal(balance, 40);
  assert.deepEqual(auditActions(), ["SUBMISSION_ACCEPTED"]);
  assert.deepEqual(pushes, ["s1"]);
});

await check("a delivery for a submission that does not exist is acked and never recorded", async () => {
  const response = await approved("no-such-submission", { approved_hours: 4 }, "missing");

  assert.equal(response.status, 204);
  assert.equal(deliveries.size, 0, "an unknown submission was recorded as delivered");
  assert.deepEqual(auditActions(), []);
  const [entry] = logs.filter((line) => line.level === "error");
  assert.ok(entry, "an unknown submission left no trace");
  assert.equal(entry!.fields.externalId, "missing");
  assert.equal(entry!.fields.deliveryId, "no-such-submission");
  assert.match(entry!.message, /nothing to apply/);
});

await check("an approval never pays more than the maker claimed when ari adds lapse on top", async () => {
  const row = seed({ hackatimeHours: 7.5 });
  const response = await approved("inflated", {
    approved_seconds: 31490,
    minutes_breakdown: { hackatime: 83, journals: 0, lapse: 442, program: 0 },
  });

  assert.equal(response.status, 204);
  assert.equal(row.status, "ACCEPTED");
  assert.ok(Math.abs((row.ariApprovedHours as number) - 7.5) < 0.05);
  assert.ok(Math.abs((row.ariReportedHours as number) - 31490 / 3600) < 1e-9);
});

await check("an approval for a settled submission is surfaced and acked", async () => {
  seed({ status: "ACCEPTED", creditsAwarded: 40 });
  balance = 40;
  const response = await approved("already-settled", { approved_hours: 9 });

  assert.equal(response.status, 204);
  assert.deepEqual([...deliveries], ["already-settled"]);
  assert.equal(balance, 40);
  assert.deepEqual(auditActions(), ["SUBMISSION_APPROVAL_ALREADY_SETTLED"]);
  const [entry] = logFor("warn", "already settled");
  assert.ok(entry, "a second approval left no warning");
  assert.equal(entry!.fields.submissionId, "s1");
});

await check("an approval with no hours figure is refused, warned about and acked", async () => {
  seed({ ariSubmissionId: ARI_ID });
  const response = await approved("no-hours");

  assert.equal(response.status, 204);
  assert.deepEqual([...deliveries], ["no-hours"]);
  assert.equal(balance, 0);
  assert.deepEqual(auditActions(), ["SUBMISSION_APPROVAL_WITHOUT_HOURS"]);
  const [entry] = logFor("warn", "no hours figure");
  assert.ok(entry, "a figureless approval left no warning");
  assert.equal(entry!.fields.deliveryId, "no-hours");
});

await check("an approval over the credit ceiling pays nothing and says so", async () => {
  const row = seed({ hackatimeHours: 99999 });
  const response = await approved("over-ceiling", { approved_hours: 99999 });

  assert.equal(response.status, 204);
  assert.equal(row.status, "ACCEPTED");
  assert.equal(row.creditsAwarded, 0);
  assert.equal(balance, 0);
  const [entry] = logFor("warn", "credit ceiling");
  assert.ok(entry, "an over-ceiling approval left no warning");
  assert.equal(entry!.fields.submissionId, "s1");
});

await check("a requeue writes a phase the maker can still resend from", async () => {
  const row = seed({ status: "REJECTED", ariSubmissionId: ARI_ID, ariPhase: "reviewed", ariDecision: "rejected" });
  const response = await sendReset("requeue", "review.requeued");

  assert.equal(response.status, 204);
  assert.equal(row.status, "SUBMITTED");
  assert.ok(
    ARI_PENDING_PHASES.has(row.ariPhase ?? ""),
    `ariPhase "${row.ariPhase}" is not a phase a maker may resend from`,
  );
  assert.deepEqual(auditActions(), ["SUBMISSION_REQUEUED"]);
});

await check("a revert reverses credits and leaves changes requested, so the maker can ship again", async () => {
  seed({ status: "ACCEPTED", creditsAwarded: 40, ariSubmissionId: ARI_ID });
  balance = 40;

  const response = await sendReset("revert", "review.reverted");
  assert.equal(response.status, 204);
  assert.equal(submissions[0]!.ariPhase, "reviewed");
  assert.equal(submissions[0]!.ariDecision, "changes");
  assert.equal(submissions[0]!.status, "REJECTED");
  assert.ok(submissions[0]!.reviewedAt instanceof Date);
  assert.ok(submissions[0]!.reviewReason);
  assert.equal(balance, 0);
  assert.deepEqual(ledger.map((row) => row.amount), [-40]);
  assert.deepEqual(auditActions(), ["SUBMISSION_REQUEUED"]);
  assert.deepEqual(creditActions(), ["CREDITS_REVERSED"]);
});

await check("a reset our accounting refuses is quarantined with the reason", async () => {
  seed({ status: "ACCEPTED", creditsAwarded: 40, ariSubmissionId: ARI_ID, hackatimeSourceUid: null });
  balance = 40;

  const response = await sendReset("quarantined-reset", "review.requeued");
  assert.equal(response.status, 204);
  assert.equal(submissions[0]!.status, "REJECTED");
  assert.match(String(submissions[0]!.reviewReason), /quarantin/i);
  assert.equal(balance, 0);
  assert.deepEqual(auditActions(), ["SUBMISSION_REQUEUE_QUARANTINED"]);
});

await check("a ship update touches nothing but the sync stamp", async () => {
  const row = seed();
  const updated = await shipUpdated("ship-updated");
  assert.equal(updated.status, 204);
  assert.equal(row.status, "SUBMITTED");
  assert.equal(row.creditsAwarded, null);
  assert.ok(row.ariLastSyncAt instanceof Date);
  assert.deepEqual(auditActions(), []);
  assert.deepEqual([...deliveries], ["ship-updated"]);
});

await check("a failed fraud check is recorded and audited but moves no money", async () => {
  const row = seed();
  balance = 0;

  const response = await fraud("fraud-failed", "failed");
  assert.equal(response.status, 204);

  assert.equal(row.ariFraudVerdict, "failed");
  assert.equal(row.ariFraudTrustScore, 10);
  assert.ok(row.ariFraudCheckedAt instanceof Date);
  assert.deepEqual(row.ariFraudChecks, [
    { slack_id: MAKER.slackId, trust_score: 10, justification: null },
  ]);

  assert.equal(row.creditsAwarded, null, "a failed fraud check must not award anything");
  assert.equal(row.status, "SUBMITTED", "a failed fraud check must not change the status");
  assert.equal(balance, 0, "a failed fraud check must not move the balance");
  assert.deepEqual(creditActions(), []);

  assert.deepEqual(auditActions(), ["SUBMISSION_FRAUD_FAILED"]);
  const [entry] = logFor("error", "fraud check failed");
  assert.ok(entry, "a failed fraud check left no error log");
  assert.equal(entry!.fields.submissionId, "s1");
});

await check("a failed fraud check leaves already-credited submissions credited", async () => {
  const row = seed({ status: "ACCEPTED", creditsAwarded: 40, ariSubmissionId: ARI_ID });
  balance = 40;

  const response = await fraud("fraud-after-approval", "failed", [
    { email: MAKER.email, slack_id: MAKER.slackId, trust_score: 4, justification: "Shared email across projects" },
    { email: MAKER.email, slack_id: null, trust_score: 9, justification: null },
  ]);
  assert.equal(response.status, 204);

  assert.equal(row.ariFraudVerdict, "failed");
  assert.equal(row.ariFraudTrustScore, 4, "the weakest identity decides the headline score");
  assert.equal(row.creditsAwarded, 40, "reversing here is a human decision, not the webhook's");
  assert.equal(row.status, "ACCEPTED");
  assert.equal(balance, 40, "the balance must be untouched so an admin can reverse deliberately");
  assert.deepEqual(creditActions(), []);

  const audit = audits.find((a) => a.action === "SUBMISSION_FRAUD_FAILED");
  assert.equal(audit!.afterValue.creditsAwardedAtFraudCheck, 40);
  assert.equal(audit!.afterValue.statusAtFraudCheck, "ACCEPTED");
});

await check("a passed fraud check is recorded without an audit row", async () => {
  const row = seed();
  const response = await fraud("fraud-passed", "passed");
  assert.equal(response.status, 204);

  assert.equal(row.ariFraudVerdict, "passed");
  assert.equal(row.ariFraudTrustScore, 10);
  assert.equal(row.creditsAwarded, null);
  assert.deepEqual(auditActions(), []);
  assert.deepEqual(logFor("error", "fraud check failed"), []);
});

await check("a fraud check with no trust score records a null, not a zero", async () => {
  const row = seed();
  const response = await fraud("fraud-null-score", "failed", [
    { email: MAKER.email, slack_id: MAKER.slackId, trust_score: null, justification: null },
  ]);
  assert.equal(response.status, 204);
  assert.equal(row.ariFraudVerdict, "failed");
  assert.equal(row.ariFraudTrustScore, null);
});

await check("an event name we do not know is acked, warned about and recorded", async () => {
  seed();
  const response = await post("future-event", { event: "review.escalated", id: ARI_ID, external_id: "s1" });

  assert.equal(response.status, 204);
  assert.equal(deliveries.size, 0, "an unknown event was recorded as delivered");
  assert.deepEqual(auditActions(), []);
  const [entry] = logFor("warn", "does not handle");
  assert.ok(entry, "an unknown event left no warning");
  assert.equal(entry!.fields.deliveryId, "future-event");
  assert.equal(entry!.fields.eventName, "review.escalated");
});

await check("no diagnostic reaches console instead of the structured logger", async () => {
  seed({ status: "REJECTED" });
  await approved("console-check-a", { approved_hours: 4 });

  seed({ id: "s2", status: "ACCEPTED", creditsAwarded: 40 });
  balance = 40;
  await approved("console-check-b", { approved_hours: 9 });

  seed({ id: "s3", ariSubmissionId: ARI_ID });
  await approved("console-check-c");

  seed({ id: "s4", hackatimeHours: 99999 });
  await approved("console-check-d", { approved_hours: 99999 });

  seed({ id: "s5", hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null });
  await approved("console-check-e", { approved_hours: 4 });

  await post("console-check-f", { event: "review.escalated", id: ARI_ID, external_id: "s5" });
  await post("console-check-g", {
    event: "review.fraud", decision: null, id: ARI_ID, external_id: "s5",
    maker: { email: MAKER.email, name: "Maker", slack_id: MAKER.slackId, hackatime_id: MAKER.hackatimeUid },
    ship: {
      title: "Fixture", description: null, track: "other", thumbnail_url: null,
      authors: [], repo_url: "https://example.test/code", demo_url: null, hackatime_projects: [],
    },
    collaborators: [], review: review(),
    fraud: { verdict: "failed", email: MAKER.email, slack_id: MAKER.slackId, trust_score: 1, checks: [], justification: null },
  });

  assert.deepEqual(
    consoleLines,
    [],
    `these diagnostics went to the console, where production drops them: ${consoleLines.join(" | ")}`,
  );
  assert.ok(logs.length >= 7, `only ${logs.length} structured diagnostics were emitted`);
});

await check("no diagnostic carries the reviewer's note or the maker's email", async () => {
  seed();
  await approved("pii-check", {
    note_to_maker: "Kind words that must never be logged",
    justification: { technical_features: "A BVH and a material model." },
  });
  const logged = JSON.stringify(logs) + consoleLines.join("");
  assert.ok(!logged.includes("Kind words"), "the reviewer's note reached a log line");
  assert.ok(!logged.includes("maker@example.test"), "a maker email reached a log line");
});

function seedTeammate(overrides: Row = {}): Submission {
  return seed({
    id: "s2",
    userId: "mate",
    hackatimeHours: 3,
    hackatimeSourceUid: "ht-mate",
    hackatimeSourceProjects: ["mate-1"],
    teamLeadSubmissionId: "s1",
    user: { email: "mate@example.test", slackId: "U2" },
    ...overrides,
  });
}

function submissionActions(): string[] {
  return auditActions().filter((action) => action.startsWith("SUBMISSION_"));
}

const mateEntry = { email: "mate@example.test", name: "Mate", slack_id: "U2", hackatime_id: "ht-mate" };

await check("a team approval pays each teammate their own approved hours", async () => {
  seed();
  seedTeammate();
  const response = await approved("team-approve", { approved_hours: 2 }, "s1", [
    { ...mateEntry, approved_hours: 3 },
  ]);

  assert.equal(response.status, 204);
  const [lead, mate] = submissions;
  assert.equal(lead!.status, "ACCEPTED");
  assert.equal(mate!.status, "ACCEPTED");
  assert.equal(lead!.ariApprovedHours, 2);
  assert.equal(mate!.ariApprovedHours, 3);
  assert.equal(mate!.ariSubmissionId, null, "a teammate row took the lead's ari identity");
  assert.deepEqual(
    ledger.map((row) => [row.userId, row.amount]),
    [[MAKER.id, lead!.creditsAwarded], ["mate", mate!.creditsAwarded]],
  );
  assert.deepEqual(submissionActions(), ["SUBMISSION_ACCEPTED", "SUBMISSION_ACCEPTED"]);
});

await check("a teammate ari sent no hours for is held, not paid the maker's hours", async () => {
  seed();
  seedTeammate();
  await approved("team-no-hours", { approved_hours: 2 }, "s1", []);

  const [lead, mate] = submissions;
  assert.equal(lead!.status, "ACCEPTED");
  assert.equal(mate!.status, "SUBMITTED");
  assert.equal(mate!.creditsAwarded, null);
  assert.deepEqual(ledger.map((row) => row.userId), [MAKER.id]);
  assert.deepEqual(submissionActions(), ["SUBMISSION_ACCEPTED", "SUBMISSION_APPROVAL_WITHOUT_HOURS"]);
});

await check("a thesis team approval pays a teammate from approved_seconds", async () => {
  seed();
  seedTeammate();
  await approved("team-seconds", { approved_seconds: 7200 }, "s1", [
    { ...mateEntry, approved_seconds: 10800 },
  ]);

  const [lead, mate] = submissions;
  assert.equal(lead!.ariApprovedHours, 2);
  assert.equal(mate!.ariApprovedHours, 3);
  assert.equal(mate!.creditsAwarded, 30);
  assert.deepEqual(ledger.map((row) => row.amount), [20, 30]);
  assert.deepEqual(submissionActions(), ["SUBMISSION_ACCEPTED", "SUBMISSION_ACCEPTED"]);
});

await check("a team approval with a valid zine pays every member times eleven", async () => {
  seed();
  seedTeammate();
  await approved(
    "team-zine",
    {
      approved_seconds: 7200,
      fields: [{ key: "valid_zine", label: "Valid zine", type: "checkbox", value: true }],
    },
    "s1",
    [{ ...mateEntry, approved_seconds: 10800 }],
  );

  const [lead, mate] = submissions;
  assert.equal(lead!.creditsAwarded, 22);
  assert.equal(mate!.creditsAwarded, 33);
  assert.equal(mate!.zineBonus, true);
  assert.deepEqual(ledger.map((row) => row.amount), [22, 33]);
});

await check("replaying a team approval, or sending a second one, never pays anyone twice", async () => {
  seed();
  seedTeammate();
  const collaborators = [{ ...mateEntry, approved_seconds: 10800 }];
  await approved("team-replay", { approved_seconds: 7200 }, "s1", collaborators);
  const replay = await approved("team-replay", { approved_seconds: 7200 }, "s1", collaborators);
  assert.equal(replay.status, 204);
  await approved("team-replay-again", { approved_seconds: 7200 }, "s1", collaborators);

  assert.deepEqual(ledger.map((row) => row.amount), [20, 30]);
  assert.equal(balance, 50);
  assert.deepEqual(submissions.map((row) => row.creditsAwarded), [20, 30]);
  assert.ok(balance >= 0);
});

await check("a revert takes back every teammate's credit as well as the lead's", async () => {
  seed({ status: "ACCEPTED", creditsAwarded: 20, ariSubmissionId: ARI_ID });
  seedTeammate({ status: "ACCEPTED", creditsAwarded: 30 });
  balance = 50;

  const response = await sendReset("team-revert", "review.reverted");
  assert.equal(response.status, 204);
  const [lead, mate] = submissions;
  assert.equal(lead!.creditsAwarded, null);
  assert.equal(mate!.creditsAwarded, null);
  assert.equal(mate!.status, "REJECTED");
  assert.equal(balance, 0);
  assert.deepEqual(ledger.map((row) => row.amount).sort((a, b) => a - b), [-30, -20]);
  await sendReset("team-revert-again", "review.reverted");
  assert.equal(balance, 0);
  assert.ok(balance >= 0);
});

await check("a collaborator entry without hours holds the teammate, never pays the lead's hours", async () => {
  seed();
  seedTeammate();
  await approved("team-entry-no-hours", { approved_seconds: 7200 }, "s1", [mateEntry]);

  const [lead, mate] = submissions;
  assert.equal(lead!.status, "ACCEPTED");
  assert.equal(mate!.status, "SUBMITTED");
  assert.equal(mate!.creditsAwarded, null);
  assert.deepEqual(ledger.map((row) => row.userId), [MAKER.id]);
  assert.deepEqual(submissionActions(), ["SUBMISSION_ACCEPTED", "SUBMISSION_APPROVAL_WITHOUT_HOURS"]);
});

await check("an explicit zero for a teammate settles at zero credit with no missing-hours audit", async () => {
  seed();
  seedTeammate();
  await approved("team-zero", { approved_seconds: 7200 }, "s1", [
    { ...mateEntry, approved_seconds: 0 }
  ]);

  const [lead, mate] = submissions;
  assert.equal(lead!.creditsAwarded, 20);
  assert.equal(mate!.status, "ACCEPTED");
  assert.equal(mate!.creditsAwarded, 0);
  assert.deepEqual(ledger.map((row) => row.amount), [20]);
  assert.deepEqual(submissionActions(), ["SUBMISSION_ACCEPTED", "SUBMISSION_ACCEPTED"]);
  assert.ok(!submissionActions().includes("SUBMISSION_APPROVAL_WITHOUT_HOURS"));
});

await check("a null seconds figure for a teammate is held like no figure at all", async () => {
  seed();
  seedTeammate();
  await approved("team-null", { approved_seconds: 7200 }, "s1", [
    { ...mateEntry, approved_seconds: null }
  ]);

  const [lead, mate] = submissions;
  assert.equal(lead!.status, "ACCEPTED");
  assert.equal(mate!.status, "SUBMITTED");
  assert.equal(mate!.creditsAwarded, null);
  assert.deepEqual(ledger.map((row) => row.userId), [MAKER.id]);
  assert.deepEqual(submissionActions(), ["SUBMISSION_ACCEPTED", "SUBMISSION_APPROVAL_WITHOUT_HOURS"]);
});

await check("changes requested on a team ship reopen every teammate", async () => {
  seed();
  seedTeammate();
  const response = await post("team-changes", {
    event: "review.changes",
    decision: "changes",
    id: ARI_ID,
    external_id: "s1",
    maker: { email: MAKER.email, name: "Maker", slack_id: MAKER.slackId, hackatime_id: MAKER.hackatimeUid },
    ship: {
      title: "Fixture", description: null, track: "other", thumbnail_url: null,
      authors: [], repo_url: "https://example.test/code", demo_url: null, hackatime_projects: [],
    },
    collaborators: [{ ...mateEntry, note_to_maker: "Add a wiring diagram" }],
    review: review({ note_to_maker: "Add a demo video" }),
  });

  assert.equal(response.status, 204);
  const [lead, mate] = submissions;
  assert.equal(lead!.status, "REJECTED");
  assert.equal(mate!.status, "REJECTED");
  assert.equal(mate!.ariDecision, "changes");
  assert.equal(lead!.reviewReason, "Add a demo video");
  assert.equal(mate!.reviewReason, "Add a wiring diagram");
});

await check("hardware shipped without hackatime is paid the reviewer's hours with no deflation note", async () => {
  seed({
    hackatimeWaived: true,
    hackatimeHours: null,
    hackatimeSourceUid: null,
    hackatimeSourceProjects: [],
    hackatimeSourceStartDate: null,
  });
  await approved("hardware-waived", { approved_hours: 6, note_to_maker: "Lovely board" });

  const [lead] = submissions;
  assert.equal(lead!.status, "ACCEPTED");
  assert.equal(lead!.ariApprovedHours, 6);
  assert.equal(lead!.reviewReason, "Lovely board");
  assert.equal(ledger.length, 1);
});

if (failures.length) {
  realWarn.call(console, failures.join("\n"));
  throw new Error(failures.join("\n"));
}
console.warn = realWarn;
console.error = realError;
console.log("Ari webhook delivery checks passed");
