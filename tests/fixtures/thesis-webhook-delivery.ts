// one long file on purpose: every case shares the same in-memory prisma double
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
const MAKER = { id: "maker", email: "maker@example.test", slackId: "U1", hackatimeUid: "ht-maker", creditsBalance: 0 };

let submissions: Submission[] = [];
let deliveries: Set<string> = new Set();
let ledger: Row[] = [];
let balance = 0;
let audits: Row[] = [];
let logs: Logged[] = [];
let pushes: string[] = [];
let notified: string[] = [];
const projects = new Map<string, Row>();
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
    project: {
      findUnique: async ({ where }: Row) => projects.get(where.id) ?? null,
      update: async ({ where, data }: Row) => {
        const found = projects.get(where.id);
        if (!found) throw new Error("no such project");
        Object.assign(found, data);
        return found;
      },
    },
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
  RATE_LIMITS: {
    ariWebhook: { windowMs: 60000, maxRequests: 120, keyPrefix: "ari" },
    thesisWebhook: { windowMs: 60000, maxRequests: 120, keyPrefix: "thesis" },
  },
}));
mock.module("@/lib/services/review-notify.service", () => ({
  notifyMakerOfReview: async (id: string) => { notified.push(id); },
  notifyMakerOfFraudReview: async () => {},
}));
mock.module("@/lib/unified", () => ({
  pushFinalSubmission: async (id: string) => { pushes.push(id); },
}));
mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: <T,>(fn: T) => fn,
  unstable_noStore: () => {},
}));

process.env.FEATURE_ARI = "true";
process.env.ARI_PROGRAM_ID = "fixture-program";
process.env.ARI_SIGNING_SECRET = "fixture-signing";
process.env.ARI_WEBHOOK_SECRET = "fixture-ari-webhook";
process.env.FEATURE_THESIS = "true";
process.env.THESIS_URL = "https://thesis.example.test";
process.env.THESIS_PROGRAM_ID = "fixture-thesis";
process.env.THESIS_SIGNING_SECRET = "fixture-thesis-signing";
process.env.THESIS_WEBHOOK_SECRET = SECRET;

const { readFileSync } = await import("node:fs");
const { Ari } = await import("@hackclub/ari");
const { POST } = await import("@/app/api/webhooks/thesis/route");
const { POST: ariPost } = await import("@/app/api/webhooks/ari/route");

const fixtureDir = new URL("../contracts/fixtures/review/", import.meta.url);
function fixture(name: string): Row {
  return JSON.parse(readFileSync(new URL(`${name}.json`, fixtureDir), "utf8")).body as Row;
}

const EXTERNAL_ID = "sub_9f2c";
const THESIS_ID = "TH-42";

function seed(overrides: Row = {}): Submission {
  const row: Submission = {
    id: EXTERNAL_ID,
    userId: MAKER.id,
    projectId: "p1",
    title: "Fixture",
    status: "SUBMITTED",
    creditsAwarded: null,
    hackatimeHours: 8,
    hackatimeSourceUid: MAKER.hackatimeUid,
    hackatimeSourceProjects: ["source-1"],
    hackatimeSourceStartDate: "2026-09-01",
    hackatimeWaived: false,
    teamLeadSubmissionId: null,
    ariSubmissionId: THESIS_ID,
    reviewPlatform: "thesis",
    reviewSequence: null,
    ariPhase: "review",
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

async function signedRequest(route: typeof POST, secret: string, deliveryId: string, payload: Row, tamper = false) {
  const body = JSON.stringify(payload);
  const headers = await Ari.webhooks.generateTestHeaders(body, { secret, delivery_id: deliveryId });
  return route(new Request("https://embassy.test/api/webhooks/thesis", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: tamper ? body.replace("sub_9f2c", "sub_0000") : body,
  }));
}

function post(deliveryId: string, payload: Row): Promise<Response> {
  return signedRequest(POST, SECRET, deliveryId, payload);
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
  notified = [];
  consoleLines = [];
  projects.clear();
  projects.set("p1", { id: "p1", permanentlyRejectedAt: null, permanentlyRejectedReason: null });
}

function auditActions(): string[] {
  return audits.filter((row) => !String(row.action).startsWith("CREDITS_")).map((row) => String(row.action));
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

function untouched(row: Submission): void {
  assert.equal(row.status, "SUBMITTED");
  assert.equal(row.creditsAwarded, null);
  assert.equal(ledger.length, 0);
  assert.deepEqual(notified, []);
  assert.deepEqual(pushes, []);
  assert.deepEqual(auditActions(), []);
  assert.equal(projects.get("p1")!.permanentlyRejectedAt, null);
}

await check("a bad signature is refused and changes nothing", async () => {
  const row = seed();
  const response = await signedRequest(POST, SECRET, "bad-1", fixture("v2-review-approved"), true);
  assert.equal(response.status, 400);
  const wrongSecret = await signedRequest(POST, "another-secret", "bad-2", fixture("v2-review-approved"));
  assert.equal(wrongSecret.status, 400);
  untouched(row);
  assert.equal(deliveries.size, 0);
});

await check("a v2 approval credits, pushes to unified, tells the maker and stores the sequence", async () => {
  const row = seed();
  const response = await post("approve-1", fixture("v2-review-approved"));
  assert.equal(response.status, 204);
  assert.equal(row.status, "ACCEPTED");
  assert.equal(row.ariApprovedHours, 7);
  assert.equal(row.ariDecision, "approved");
  assert.equal(row.reviewSequence, 7);
  assert.equal(row.reviewPlatform, "thesis");
  assert.equal(row.ariSubmissionId, THESIS_ID);
  assert.match(String(row.ariTechnicalFeatures), /Web Audio/);
  assert.match(String(row.ariDeflationReason), /abandoned landing page/);
  assert.equal(ledger.length, 1);
  assert.deepEqual(notified, [EXTERNAL_ID]);
  assert.deepEqual(pushes, [EXTERNAL_ID]);
  assert.deepEqual(auditActions(), ["SUBMISSION_ACCEPTED"]);
  assert.equal(audits.find((entry) => entry.action === "SUBMISSION_ACCEPTED")!.actor, "thesis");
});

await check("a resent delivery and a lower sequence do not pay twice", async () => {
  const row = seed();
  await post("approve-1", fixture("v2-review-approved"));
  const again = await post("approve-1", fixture("v2-review-approved"));
  assert.equal(again.status, 204);
  const newId = await post("approve-2", fixture("v2-review-approved"));
  assert.equal(newId.status, 204);
  const stale = await post("claim-late", fixture("v2-review-claimed"));
  assert.equal(stale.status, 204);
  assert.equal(ledger.length, 1);
  assert.deepEqual(pushes, [EXTERNAL_ID]);
  assert.equal(row.ariPhase, "reviewed");
  assert.equal(row.reviewSequence, 7);
});

await check("a v1 approval without v2 keys still settles through the thesis route", async () => {
  const row = seed();
  const body = { ...fixture("v1-review-approved"), external_id: EXTERNAL_ID };
  const response = await post("v1-approve", body);
  assert.equal(response.status, 204);
  assert.equal(row.status, "ACCEPTED");
  assert.equal(ledger.length, 1);
  assert.equal(row.reviewSequence, null);
});

await check("an approval with only the t2 handbook still stores the justification", async () => {
  const row = seed();
  const body = fixture("v2-review-approved");
  (body.review as Row).justification = undefined;
  await post("handbook", body);
  assert.equal(row.status, "ACCEPTED");
  assert.match(String(row.ariTechnicalFeatures), /Web Audio/);
});

await check("changes requested rejects the attempt for a fix and reship", async () => {
  const row = seed();
  const response = await post("changes", fixture("v2-review-changes-t2"));
  assert.equal(response.status, 204);
  assert.equal(row.status, "REJECTED");
  assert.equal(row.ariDecision, "changes");
  assert.equal(ledger.length, 0);
  assert.deepEqual(notified, [EXTERNAL_ID]);
  assert.equal(projects.get("p1")!.permanentlyRejectedAt, null);
});

await check("a fraud rejection stays reshippable", async () => {
  const row = seed();
  await post("fraud-rejected", fixture("v2-review-rejected-fraud"));
  assert.equal(row.status, "REJECTED");
  assert.equal(row.ariDecision, "rejected");
  assert.equal(projects.get("p1")!.permanentlyRejectedAt, null);
  assert.deepEqual(notified, [EXTERNAL_ID]);
});

await check("a permanent rejection blocks the project and tells the maker", async () => {
  const row = seed();
  await post("permanent", fixture("v2-review-rejected-permanent"));
  assert.equal(row.status, "REJECTED");
  const project = projects.get("p1")!;
  assert.ok(project.permanentlyRejectedAt instanceof Date);
  assert.match(String(project.permanentlyRejectedReason), /fork of another synth/);
  assert.deepEqual(notified, [EXTERNAL_ID]);
  assert.equal(audits.find((entry) => entry.action === "SUBMISSION_REJECTED")!.afterValue.permanent, true);
});

await check("a revert keeps the reviewer note for the maker", async () => {
  const row = seed({ status: "ACCEPTED", creditsAwarded: 3, ariPhase: "reviewed" });
  const body: Row = { ...fixture("v2-review-changes-t2"), event: "review.reverted", decision: null };
  (body.review as Row).note_to_maker = "the approved hours did not hold up, please recount";
  const response = await post("reverted-note", body);
  assert.equal(response.status, 204);
  assert.equal(row.status, "REJECTED");
  assert.equal(row.creditsAwarded, null);
  assert.equal(row.ariDecision, "changes");
  assert.equal(row.reviewReason, "the approved hours did not hold up, please recount");
});

await check("a revert without a reviewer note falls back to the stock reason", async () => {
  const row = seed({ status: "ACCEPTED", creditsAwarded: 3, ariPhase: "reviewed" });
  const body: Row = { ...fixture("v2-review-changes-t2"), event: "review.reverted", decision: null };
  (body.review as Row).note_to_maker = "   ";
  await post("reverted-bare", body);
  assert.match(String(row.reviewReason), /approval was taken back/);
});

await check("an older rejection arriving late changes nothing and is acknowledged", async () => {
  const row = seed();
  await post("approve-1", fixture("v2-review-approved"));
  const stale = await post("permanent-late", fixture("v2-review-rejected-permanent"));
  assert.equal(stale.status, 204);
  assert.equal(row.status, "ACCEPTED");
  assert.equal(row.reviewSequence, 7);
  assert.equal(projects.get("p1")!.permanentlyRejectedAt, null);
});

await check("a resent permanent rejection is acknowledged and applied once", async () => {
  const row = seed();
  await post("permanent", fixture("v2-review-rejected-permanent"));
  const resend = await post("permanent", fixture("v2-review-rejected-permanent"));
  assert.equal(resend.status, 204);
  assert.equal(row.reviewSequence, 3);
  assert.deepEqual(notified, [EXTERNAL_ID]);
  assert.equal(audits.filter((entry) => entry.action === "SUBMISSION_REJECTED").length, 1);
});

await check("a rejection marked not permanent leaves the project open", async () => {
  seed();
  const body = fixture("v2-review-rejected-permanent");
  ((body as Row).rejection as Row).permanent = false;
  await post("not-permanent", body);
  assert.equal(projects.get("p1")!.permanentlyRejectedAt, null);
});

await check("fraud verdicts are recorded without moving money", async () => {
  const row = seed();
  await post("fraud-failed", fixture("v2-review-fraud-failed"));
  assert.equal(row.ariFraudVerdict, "failed");
  assert.equal(row.ariFraudTrustScore, 3);
  assert.deepEqual(auditActions(), ["SUBMISSION_FRAUD_FAILED"]);
  assert.equal(ledger.length, 0);
  assert.equal(row.status, "SUBMITTED");
});

await check("a passed fraud verdict leaves no audit entry", async () => {
  const row = seed();
  const body = fixture("v2-review-fraud-failed");
  (body.fraud as Row).verdict = "passed";
  (body.fraud as Row).score = 8;
  (body.fraud as Row).checks = [{ email: "m@example.test", slack_id: null, trust_score: 8, justification: null }];
  await post("fraud-passed", body);
  assert.equal(row.ariFraudVerdict, "passed");
  assert.deepEqual(auditActions(), []);
});

const stageFixtures: Array<[string, string | null]> = [
  ["v2-review-claimed", "review"],
  ["v2-review-released", "review"],
  ["v2-fraud-sent", "fraud_review"],
  ["v2-t1-decided-approved", "fraud_review"],
  ["v2-t1-decided-rejected-permanent", "reviewed"],
  ["v2-fraud-scored-passed", "under_review"],
  ["v2-fraud-scored-failed", "reviewed"],
  ["v2-t2-decided-approved", "second_pass"],
  ["v2-t3-decided-approved", "reviewed"],
  ["v2-ship-withdrawn", "review"],
];
for (const [name, phase] of stageFixtures) {
  await check(`stage event ${name} changes display state only`, async () => {
    const row = seed();
    const response = await post(`stage-${name}`, fixture(name));
    assert.equal(response.status, 204);
    untouched(row);
    assert.equal(row.ariPhase, phase);
    assert.equal(row.reviewSequence, fixture(name).sequence);
  });
}

function shipEnteredT1(): Row {
  const envelope = fixture("v2-review-claimed");
  delete envelope.claim;
  delete envelope.actor;
  return {
    ...envelope,
    event: "ship.updated",
    ship: { title: "Fixture", description: null, track: "other", thumbnail_url: null, authors: [], repo_url: "https://example.test/code", demo_url: null, hackatime_projects: [] },
    edited_by: null,
    changes: []
  };
}

await check("a v2 ship.updated moves the phase of an open ship and nothing else", async () => {
  const row = seed({ ariPhase: "processing" });
  const body = shipEnteredT1();
  const response = await post("entered-t1", body);
  assert.equal(response.status, 204);
  untouched(row);
  assert.equal(row.ariPhase, "review");
  assert.ok(row.ariLastSyncAt instanceof Date);
});

await check("a v2 ship.updated never touches a settled submission's phase", async () => {
  const row = seed({ status: "ACCEPTED", creditsAwarded: 3, ariPhase: "reviewed" });
  const body = shipEnteredT1();
  await post("late-entered-t1", body);
  assert.equal(row.ariPhase, "reviewed");
  assert.equal(row.status, "ACCEPTED");
  assert.equal(row.creditsAwarded, 3);
});

await check("fraud.scored writes the score and verdict", async () => {
  const row = seed();
  await post("scored", fixture("v2-fraud-scored-failed"));
  assert.equal(row.ariFraudVerdict, "failed");
  assert.equal(row.ariFraudTrustScore, 3);
  assert.ok(row.ariFraudCheckedAt instanceof Date);
});

await check("stage events never touch a settled submission", async () => {
  const row = seed({ status: "ACCEPTED", creditsAwarded: 3, ariPhase: "reviewed" });
  await post("late-stage", fixture("v2-review-claimed"));
  assert.equal(row.ariPhase, "reviewed");
  assert.equal(row.status, "ACCEPTED");
});

await check("thesis ignores a ship that lives in ari", async () => {
  const row = seed({ reviewPlatform: "ari", ariSubmissionId: "ari-ship-1" });
  const response = await post("wrong-platform", { ...fixture("v2-review-approved"), id: "ari-ship-1" });
  assert.equal(response.status, 204);
  untouched(row);
});

await check("the ari route ignores a ship that lives in thesis", async () => {
  const row = seed();
  const body = { ...fixture("v1-review-approved"), external_id: EXTERNAL_ID };
  const response = await signedRequest(ariPost, "fixture-ari-webhook", "ari-wrong", body);
  assert.equal(response.status, 204);
  untouched(row);
  assert.ok(logs.some((entry) => entry.level === "warn" && String(entry.fields.reason).includes("does not hold this ship")));
});

await check("an unknown event name is acknowledged without side effects", async () => {
  const row = seed();
  const response = await post("unknown", { event: "something.new", id: THESIS_ID, external_id: EXTERNAL_ID, sequence: 99 });
  assert.equal(response.status, 204);
  untouched(row);
  assert.equal(row.reviewSequence, null);
});


for (const [name, extra, expected] of [
  ["true", { ai_project: true, ai_share: 0.9412 }, true],
  ["absent", {}, false],
  ["false", { ai_project: false }, false],
  ["a string", { ai_project: "true" }, false],
] as const) {
  await check(`ai_project ${name} marks the ship only for a literal true`, async () => {
    const row = seed({ aiProject: false });
    const response = await post(`ai-${name}`, { ...fixture("v2-review-approved"), ...extra });
    assert.equal(response.status, 204);
    assert.equal(row.aiProject, expected);
    assert.equal(row.status, "ACCEPTED");
    assert.equal(row.ariApprovedHours, 7);
    assert.equal(ledger.length, 1);
    assert.deepEqual(notified, [EXTERNAL_ID]);
    assert.deepEqual(auditActions(), ["SUBMISSION_ACCEPTED"]);
  });
}

await check("a repeated ai approval is applied once and keeps the label", async () => {
  const row = seed({ aiProject: false });
  const body = { ...fixture("v2-review-approved"), ai_project: true };
  await post("ai-once", body);
  await post("ai-once", body);
  await post("ai-again", body);
  assert.equal(row.aiProject, true);
  assert.equal(ledger.length, 1);
  assert.deepEqual(notified, [EXTERNAL_ID]);
});

if (failures.length) {
  realWarn.call(console, failures.join("\n"));
  throw new Error(failures.join("\n"));
}
console.warn = realWarn;
console.error = realError;
console.log("Thesis webhook delivery checks passed");
