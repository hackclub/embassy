// one long file on purpose: every case shares the same in-memory prisma double
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
type Submission = Row;

const secret = "whsec_contract_test";
const thesisId = "TH-42";
const concreteTimestamp = "2026-11-30T12:00:00Z";
const maker = { id: "maker", hackatimeUid: "ht-maker" };

let submissions: Submission[] = [];
let deliveries = new Set<string>();
let ledger: Row[] = [];
let balance = 0;
let pushes: string[] = [];
let notified: string[] = [];
const projects = new Map<string, Row>();

const realWarn = console.warn;
const realError = console.error;
console.warn = () => {};
console.error = () => {};

function matches(row: Submission, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR")
      return (value as Row[]).some((clause) => matches(row, clause));
    if (key === "AND")
      return (value as Row[]).every((clause) => matches(row, clause));
    if (key === "user") return false;
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const filter = value as Row;
      if ("not" in filter)
        return filter.not === null ? row[key] == null : row[key] !== filter.not;
      if ("in" in filter) return (filter.in as unknown[]).includes(row[key]);
      if ("hasSome" in filter) {
        const names = Array.isArray(row[key]) ? (row[key] as unknown[]) : [];
        return (filter.hasSome as unknown[]).some((name) =>
          names.includes(name),
        );
      }
      if ("isEmpty" in filter) {
        const names = Array.isArray(row[key]) ? (row[key] as unknown[]) : [];
        return (names.length === 0) === filter.isEmpty;
      }
    }
    return (row[key] ?? null) === value;
  });
}

function pick(row: Submission, select: Row | undefined): Row {
  if (!select) return structuredClone(row);
  return Object.fromEntries(
    Object.keys(select).map((key) => [key, row[key] ?? null]),
  );
}

function makeClient() {
  return {
    $queryRaw: async () => [{ id: maker.id }],
    ariWebhookDelivery: {
      createMany: async ({ data }: Row) => {
        let count = 0;
        for (const row of Array.isArray(data) ? data : [data]) {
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
      update: async ({ where, data }: Row) =>
        Object.assign(projects.get(where.id)!, data),
    },
    submission: {
      findUnique: async ({ where, select }: Row) => {
        const row = submissions.find((candidate) => matches(candidate, where));
        return row ? pick(row, select) : null;
      },
      findFirst: async ({ where, select }: Row) => {
        const row = submissions.find((candidate) => matches(candidate, where));
        return row ? pick(row, select) : null;
      },
      findMany: async ({ where }: Row) =>
        submissions
          .filter((row) => matches(row, where))
          .map((row) => structuredClone(row)),
      update: async ({ where, data }: Row) => {
        const row = submissions.find((candidate) => matches(candidate, where));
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
        return { id: maker.id, creditsBalance: balance };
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

const prisma = {
  ...makeClient(),
  $transaction: async <T>(
    run: (tx: ReturnType<typeof makeClient>) => Promise<T>,
  ) => run(makeClient()),
};

function quietLogger() {
  const noop = () => {};
  return {
    trace: noop,
    debug: noop,
    info: noop,
    warn: noop,
    error: noop,
    fatal: noop,
  };
}

mock.module("@/lib/prisma", () => ({ prisma }));
mock.module("@/lib/audit", () => ({
  auditLog: async () => {},
  auditLogSafe: async () => {},
}));
mock.module("@/lib/logger", () => ({
  default: quietLogger(),
  createLogger: () => quietLogger(),
  __esModule: true,
}));
mock.module("@/lib/rate-limit", () => ({
  rateLimit: async () => ({
    allowed: true,
    remaining: 1,
    resetTime: 0,
    totalRequests: 1,
  }),
  rateLimitIdentifier: async () => ({ allowed: true }),
  getRateLimitHeaders: () => ({}),
  createRateLimitResponse: () => new Response("slow down", { status: 429 }),
  RATE_LIMITS: {
    ariWebhook: { windowMs: 60000, maxRequests: 120, keyPrefix: "ari" },
    thesisWebhook: { windowMs: 60000, maxRequests: 120, keyPrefix: "thesis" },
  },
}));
mock.module("@/lib/services/review-notify.service", () => ({
  notifyMakerOfReview: async (id: string) => {
    notified.push(id);
  },
  notifyMakerOfFraudReview: async () => {},
}));
mock.module("@/lib/unified", () => ({
  pushFinalSubmission: async (id: string) => {
    pushes.push(id);
    return { ok: true };
  },
}));
mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: <T>(fn: T) => fn,
  unstable_noStore: () => {},
}));

process.env.R2_PUBLIC_URL = "https://cdn.example.test";
process.env.FEATURE_ARI = "true";
process.env.ARI_PROGRAM_ID = "fixture-program";
process.env.ARI_SIGNING_SECRET = "fixture-signing";
process.env.ARI_WEBHOOK_SECRET = "fixture-ari-webhook";
process.env.FEATURE_THESIS = "true";
process.env.THESIS_URL = "https://thesis.example.test";
process.env.THESIS_PROGRAM_ID = "fixture-thesis";
process.env.THESIS_SIGNING_SECRET = "fixture-thesis-signing";
process.env.THESIS_WEBHOOK_SECRET = secret;

const { POST } = await import("@/app/api/webhooks/thesis/route");

type Delivery = { file: string; contract: number; body: string };

const lifecycleDirectory = new URL(
  "../contracts/fixtures/lifecycle/",
  import.meta.url,
);

// only the placeholders change: every other byte of the golden body is signed as written
function concrete(raw: string): string {
  return raw
    .replaceAll("TH-<id>", thesisId)
    .replaceAll("<timestamp>", concreteTimestamp);
}

function loadScenario(scenario: string, contract: number): Delivery[] {
  const directory = new URL(`${scenario}/`, lifecycleDirectory);
  return readdirSync(directory)
    .filter((file) => file.endsWith(".json") && file.includes(`-c${contract}-`))
    .sort()
    .map((file) => ({
      file,
      contract,
      body: concrete(readFileSync(new URL(file, directory), "utf8")),
    }));
}

function sign(body: string, deliveryId: string): Record<string, string> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.${deliveryId}.${body}`)
    .digest("hex");
  return {
    "content-type": "application/json",
    "x-ari-timestamp": timestamp,
    "x-ari-delivery-id": deliveryId,
    "x-ari-signature": signature,
  };
}

async function deliver(body: string, deliveryId: string): Promise<Response> {
  return POST(
    new Request("https://embassy.test/api/webhooks/thesis", {
      method: "POST",
      headers: sign(body, deliveryId),
      body,
    }),
  );
}

function seed(scenario: string): Submission {
  const first = loadScenario(scenario, 2)[0]!;
  const row: Submission = {
    id: JSON.parse(first.body).external_id,
    userId: maker.id,
    projectId: "p1",
    title: "Orbit",
    status: "SUBMITTED",
    creditsAwarded: null,
    hackatimeHours: 2.5,
    hackatimeSourceUid: maker.hackatimeUid,
    hackatimeSourceProjects: ["orbit"],
    hackatimeSourceStartDate: "2026-11-01",
    hackatimeWaived: false,
    teamLeadSubmissionId: null,
    ariSubmissionId: thesisId,
    reviewPlatform: "thesis",
    reviewSequence: null,
    ariPhase: "review",
    ariDecision: null,
    reviewReason: null,
  };
  submissions = [row];
  return row;
}

function reset(): void {
  submissions = [];
  deliveries = new Set();
  ledger = [];
  balance = 0;
  pushes = [];
  notified = [];
  projects.clear();
  projects.set("p1", {
    id: "p1",
    userId: maker.id,
    members: [{ userId: maker.id }],
    zineUrl: `https://cdn.example.test/zines/${maker.id}/${"0".repeat(32)}.webp`,
    permanentlyRejectedAt: null,
    permanentlyRejectedReason: null,
  });
}

async function feed(
  deliveriesToSend: Delivery[],
  afterEach?: (delivery: Delivery) => void,
) {
  for (const delivery of deliveriesToSend) {
    const response = await deliver(delivery.body, `delivery-${delivery.file}`);
    assert.equal(
      response.status,
      204,
      `${delivery.file} answered ${response.status}`,
    );
    afterEach?.(delivery);
  }
}

function nothingPaid(row: Submission): void {
  assert.equal(row.creditsAwarded, null);
  assert.equal(ledger.length, 0);
  assert.equal(balance, 0);
  assert.deepEqual(pushes, []);
}

function pushedOnce(row: Submission): void {
  assert.deepEqual(pushes, [row.id]);
}

const failures: string[] = [];
async function check(name: string, run: () => Promise<void>) {
  reset();
  try {
    await run();
  } catch (error) {
    failures.push(
      `${name}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

const phaseAfter: Record<string, string> = {
  "01-c2-t1.decided.json": "fraud_review",
  "02-c2-fraud.sent.json": "fraud_review",
  "03-c2-fraud.scored.json": "under_review",
  "05-c2-review.fraud.json": "under_review",
  "06-c2-t2.decided.json": "second_pass",
  "07-c2-t3.decided.json": "reviewed",
};

for (const contract of [1, 2]) {
  await check(
    `happy path on contract ${contract} credits floor(hours * 11) with a valid zine`,
    async () => {
      const row = seed("happy");
      await feed(loadScenario("happy", contract), (delivery) => {
        if (delivery.file.includes("review.approved")) return;
        assert.equal(row.status, "SUBMITTED", delivery.file);
        assert.equal(row.creditsAwarded, null, delivery.file);
        assert.deepEqual(pushes, [], delivery.file);
        if (contract === 2 && phaseAfter[delivery.file])
          assert.equal(row.ariPhase, phaseAfter[delivery.file], delivery.file);
      });
      assert.equal(row.status, "ACCEPTED");
      assert.equal(row.ariPhase, "reviewed");
      assert.equal(row.ariDecision, "approved");
      assert.equal(row.ariApprovedHours, 2.5);
      assert.equal(row.creditsAwarded, Math.floor(2.5 * 11));
      assert.equal(row.zineBonus, true);
      assert.equal(row.ariFraudVerdict, "passed");
      assert.equal(row.reviewSequence, contract === 2 ? 7 : null);
      assert.deepEqual(
        ledger.map((entry) => entry.amount),
        [27],
      );
      assert.equal(balance, 27);
      assert.deepEqual(notified, [row.id]);
      pushedOnce(row);
    },
  );

  await check(
    `happy path on contract ${contract} credits hours * 10 without a valid zine`,
    async () => {
      const row = seed("happy");
      const noZine = loadScenario("happy", contract).map((delivery) => {
        if (!delivery.file.includes("review.approved")) return delivery;
        const parsed = JSON.parse(delivery.body);
        for (const field of parsed.review.fields) field.value = false;
        return { ...delivery, body: JSON.stringify(parsed) };
      });
      await feed(noZine);
      assert.equal(row.status, "ACCEPTED");
      assert.equal(row.creditsAwarded, 25);
      assert.equal(row.zineBonus, false);
      assert.equal(balance, 25);
      pushedOnce(row);
    },
  );

  await check(
    `a redelivered happy path on contract ${contract} pays and pushes once`,
    async () => {
      const row = seed("happy");
      const happy = loadScenario("happy", contract);
      await feed(happy);
      await feed(happy);
      const newDeliveryId = await deliver(
        happy.at(-1)!.body,
        "delivery-resent-later",
      );
      assert.equal(newDeliveryId.status, 204);
      assert.equal(row.creditsAwarded, 27);
      assert.deepEqual(
        ledger.map((entry) => entry.amount),
        [27],
      );
      assert.equal(balance, 27);
      pushedOnce(row);
      assert.deepEqual(notified, [row.id]);
    },
  );

  await check(
    `a revert on contract ${contract} takes the stamps back and keeps the reviewer note`,
    async () => {
      const row = seed("revert_after_approval");
      const scenario = loadScenario("revert_after_approval", contract);
      await feed(
        scenario.filter(
          (delivery) => !delivery.file.includes("review.reverted"),
        ),
      );
      assert.equal(row.creditsAwarded, 27);
      assert.equal(balance, 27);
      await feed(
        scenario.filter((delivery) =>
          delivery.file.includes("review.reverted"),
        ),
      );
      assert.equal(row.status, "REJECTED");
      assert.equal(row.creditsAwarded, null);
      assert.equal(row.ariPhase, "reviewed");
      assert.equal(row.ariDecision, "changes");
      assert.equal(row.reviewReason, "We found a problem; please resubmit.");
      assert.equal(balance, 0);
      assert.deepEqual(
        ledger.map((entry) => entry.amount),
        [27, -27],
      );
      pushedOnce(row);
    },
  );

  await check(
    `a t3 rejection on contract ${contract} leaves no credit and no push`,
    async () => {
      const row = seed("t3_reject");
      await feed(loadScenario("t3_reject", contract));
      assert.equal(row.status, "REJECTED");
      assert.equal(row.ariDecision, "rejected");
      assert.equal(row.ariPhase, "reviewed");
      assert.equal(row.reviewReason, "This is a copy of another project.");
      nothingPaid(row);
      assert.deepEqual(notified, [row.id]);
    },
  );
}

await check(
  "a t2 return to t1 keeps the ship open and pays nothing",
  async () => {
    const row = seed("t2_return");
    await feed(loadScenario("t2_return", 2), (delivery) => {
      if (delivery.file === "06-c2-t2.decided.json")
        assert.equal(row.ariPhase, "review");
    });
    assert.equal(row.status, "SUBMITTED");
    assert.equal(row.ariDecision, null);
    assert.equal(row.ariPhase, "under_review");
    assert.equal(row.reviewSequence, 8);
    nothingPaid(row);
    assert.deepEqual(notified, []);
  },
);

await check(
  "a t2 return on contract 1 is only fraud verdicts and pays nothing",
  async () => {
    const row = seed("t2_return");
    await feed(loadScenario("t2_return", 1));
    assert.equal(row.status, "SUBMITTED");
    nothingPaid(row);
  },
);

await check(
  "a delivery signed over ts.body instead of ts.deliveryId.body is refused",
  async () => {
    const row = seed("happy");
    const first = loadScenario("happy", 2)[0]!;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", secret)
      .update(`${timestamp}.${first.body}`)
      .digest("hex");
    const response = await POST(
      new Request("https://embassy.test/api/webhooks/thesis", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-ari-timestamp": timestamp,
          "x-ari-delivery-id": "wrong-base",
          "x-ari-signature": signature,
        },
        body: first.body,
      }),
    );
    assert.equal(response.status, 400);
    assert.equal(deliveries.size, 0);
    assert.equal(row.ariPhase, "review");
  },
);

if (failures.length) {
  realWarn.call(console, failures.join("\n"));
  throw new Error(failures.join("\n"));
}
console.warn = realWarn;
console.error = realError;
console.log("Lifecycle contract checks passed");
