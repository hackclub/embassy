import { beforeEach, describe, expect, mock, test } from "bun:test";
import { changesRequestedData } from "@/lib/projectReturnState";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
let submissions: Row[];
let projects: Row[];
let deliveries: Set<string>;
let ledger: Row[];
let balance: number;
let nextId: number;
let journalEntries: Row[];
let claims: Row[];
let tail = Promise.resolve();
const user = {
  id: "maker",
  email: "maker@example.test",
  slackId: "U_TEST",
  hackatimeUid: "ht-maker",
};
const people: Record<string, Row> = {
  maker: user,
  mate: {
    id: "mate",
    email: "mate@example.test",
    slackId: "U_MATE",
    hackatimeUid: "ht-mate",
  },
};
let linkedUserIds: Set<string>;
let createFailure: Error | null = null;
let secondsPerHackatimeProject: number;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return value.some((v: Row) => matches(row, v));
    if (key === "AND")
      return (Array.isArray(value) ? value : [value]).every((v: Row) =>
        matches(row, v),
      );
    if (key === "NOT") return !matches(row, value);
    if (key === "submissions") {
      return !submissions.some((ship) => ship.projectId === row.id && matches(ship, value.none));
    }
    if (value && typeof value === "object") {
      if ("not" in value) return row[key] !== value.not;
      if ("in" in value) return value.in.includes(row[key]);
      if ("hasSome" in value) {
        const arr = Array.isArray(row[key]) ? row[key] : [];
        return (value.hasSome as unknown[]).some((v) => arr.includes(v));
      }
      if ("isEmpty" in value) {
        const arr = Array.isArray(row[key]) ? row[key] : [];
        return (arr.length === 0) === value.isEmpty;
      }
      if ("some" in value) {
        const arr = Array.isArray(row[key]) ? row[key] : [];
        return arr.some((item: Row) =>
          item && typeof item === "object"
            ? matches(item, value.some)
            : item === value.some,
        );
      }
      if ("gt" in value) return row[key] > value.gt;
      if ("equals" in value) return row[key] === value.equals;
      if (key === "user") return matches(user, value);
      if (key === "project")
        return matches(
          projects.find((p) => p.id === row.projectId) ?? {},
          value,
        );
    }
    return (row[key] ?? null) === value;
  });
}
function materialize(row: Row | undefined): Row | null {
  return row
    ? {
        ...row,
        project: projects.find((p) => p.id === row.projectId) ?? null,
        user: { ...user },
      }
    : null;
}
function client() {
  return {
    project: {
      findFirst: async ({ where }: Row) =>
        projects.find((p) => matches(p, where)) ?? null,
      findUnique: async ({ where }: Row) =>
        projects.find((p) => matches(p, where)) ?? null,
      update: async ({ where, data }: Row) => {
        const row = projects.find((p) => matches(p, where));
        if (!row) throw new Error("missing project");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = projects.filter((p) => matches(p, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
    user: {
      findUnique: async ({ where }: Row) => ({
        ...(people[where?.id] ?? user),
        creditsBalance: balance,
      }),
      update: async ({ data }: Row) => {
        balance +=
          data.creditsBalance?.increment ??
          -(data.creditsBalance?.decrement ?? 0);
        return { ...user, creditsBalance: balance };
      },
    },
    orgMember: { findFirst: async () => null },
    projectMember: {
      findMany: async ({ where }: Row) =>
        projects
          .filter((project) => project.id === where.projectId)
          .flatMap((project) =>
            ((project.members ?? []) as Row[]).map((member) => ({
              ...member,
              user: { name: null, displayName: null, ...people[member.userId] },
            })),
          ),
      count: async ({ where }: Row) =>
        projects
          .filter((p) => matches(p, where))
          .reduce((sum, p) => sum + (p.members ?? []).length, 0),
    },
    projectHackatimeClaim: {
      findMany: async ({ where }: Row) =>
        claims
          .filter((c) => matches(c, where))
          .flatMap((c) =>
            (projects.find((p) => p.id === c.projectId)?.hackatimeProjects ?? []).map(
              (name: string) => ({ name }),
            ),
          ),
      count: async ({ where }: Row) =>
        claims.filter((c) => matches(c, where)).length,
    },
    journalEntry: {
      aggregate: async ({ where }: Row) => {
        const rows = journalEntries.filter((j) => matches(j, where));
        return {
          _sum: {
            capturedSeconds: rows.reduce(
              (sum, j) => sum + (j.capturedSeconds ?? 0),
              0,
            ),
          },
        };
      },
      count: async ({ where }: Row) =>
        journalEntries.filter((j) => matches(j, where)).length,
      findMany: async () => [],
    },
    submission: {
      findUnique: async ({ where }: Row) =>
        materialize(submissions.find((s) => matches(s, where))),
      findFirst: async ({ where }: Row) =>
        materialize(submissions.find((s) => matches(s, where))),
      findMany: async ({ where }: Row) =>
        submissions.filter((s) => matches(s, where)).map(materialize),
      count: async ({ where }: Row) =>
        submissions.filter((s) => matches(s, where)).length,
      create: async ({ data }: Row) => {
        if (createFailure) throw createFailure;
        const row = {
          id: `s${++nextId}`,
          status: "SUBMITTED",
          creditsAwarded: null,
          ariSubmissionId: null,
          ...data,
        };
        submissions.push(row);
        return materialize(row)!;
      },
      update: async ({ where, data }: Row) => {
        const row = submissions.find((s) => matches(s, where));
        if (!row) throw new Error("missing submission");
        Object.assign(row, data);
        return materialize(row)!;
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = submissions.filter((s) => matches(s, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
      delete: async ({ where }: Row) => {
        const row = submissions.find((s) => matches(s, where));
        submissions = submissions.filter((s) => !matches(s, where));
        return row;
      },
      deleteMany: async ({ where }: Row) => {
        const old = submissions.length;
        submissions = submissions.filter((s) => !matches(s, where));
        return { count: old - submissions.length };
      },
    },
    creditTransaction: {
      create: async ({ data }: Row) => {
        ledger.push(data);
        return data;
      },
    },
    ariWebhookDelivery: {
      findUnique: async ({ where }: Row) =>
        deliveries.has(where.deliveryId) ? where : null,
      create: async ({ data }: Row) => {
        if (deliveries.has(data.deliveryId))
          throw new Error("duplicate delivery");
        deliveries.add(data.deliveryId);
        return data;
      },
      createMany: async ({ data }: Row) => {
        const rows = Array.isArray(data) ? data : [data];
        let count = 0;
        for (const row of rows)
          if (!deliveries.has(row.deliveryId)) {
            deliveries.add(row.deliveryId);
            count++;
          }
        return { count };
      },
    },
  };
}
const db = {
  ...client(),
  $transaction: async (
    fn: (
      tx: ReturnType<typeof client> & { $queryRaw: () => Promise<Row[]> },
    ) => Promise<unknown>,
  ) => {
    let release: (() => void) | undefined;
    const tx = {
      ...client(),
      $queryRaw: async () => {
        if (!release) {
          const previous = tail;
          tail = new Promise<void>((resolve) => {
            release = resolve;
          });
          await previous;
        }
        return [{ id: user.id }];
      },
    };
    try {
      return await fn(tx);
    } finally {
      release?.();
    }
  },
};
mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/repoConflict", () => ({
	findRepoConflictMessage: async () => null
}));
const actualDoubleDip = await import("@/lib/double-dip");
mock.module("@/lib/double-dip", () => ({
  ...actualDoubleDip,
  findDoubleDip: async () => [],
}));
mock.module("next/cache", () => ({
  revalidatePath() {},
  revalidateTag() {},
  unstable_cache: <T>(fn: T) => fn,
  unstable_noStore() {},
}));
mock.module("next/navigation", () => ({
  redirect() {
    throw new Error("unexpected redirect");
  },
}));
const actualOrg = await import("@/lib/org");
mock.module("@/lib/org", () => ({
  ...actualOrg,
  getCurrentUser: async () => user,
  getCurrentUserWithRole: async () => ({ id: "admin", role: "ADMIN" }),
}));
mock.module("@/lib/hackatime", () => ({
  logLinkEvent: async () => {},
  getProjectHackatimeHours: async () => 2,
  getLinkedAccount: async (userId: string) =>
    linkedUserIds.has(userId)
      ? { hackatimeUid: people[userId]!.hackatimeUid, accessToken: "test-only" }
      : null,
  fetchClaimedDaySeconds: async () => 0,
  readTrackedTime: async (_token: string, names: string[]) => ({
    kind: "ok",
    seconds: new Map(names.map((name) => [name, secondsPerHackatimeProject])),
    missing: [] as string[],
    archived: [] as string[],
  }),
}));
mock.module("@/lib/shoutouts/enqueue", () => ({ enqueueShipShoutout: async () => {} }));
mock.module("@/lib/review", () => ({
  sendSubmissionToReview: async () => ({ ok: true, ariId: "ari-1" }),
  withdrawSubmissionFromReview: async () => {},
}));
mock.module("@/lib/review-platform", () => ({
  isReviewEnabled: () => false,
  platformHolding: () => null,
  platformForNewShip: () => null,
  platformLabel: () => "Ari",
  clientForPlatform: () => null,
}));
let audits: Row[] = [];
mock.module("@/lib/audit", () => ({
  auditLog: async (params: Row) => {
    audits.push(params);
  },
}));
mock.module("@/lib/rate-limit", () => ({
  rateLimitIdentifier: async () => ({
    allowed: true,
    remaining: 99,
    resetTime: Date.now(),
    totalRequests: 0,
  }),
  rateLimit: async () => ({
    allowed: true,
    remaining: 99,
    resetTime: Date.now(),
    totalRequests: 0,
  }),
  getRateLimitHeaders: () => ({}),
  createRateLimitResponse: () =>
    new Response("Rate limit exceeded", { status: 429 }),
  RATE_LIMITS: {
    submit: {},
    journal: {},
    shopBuy: {},
    adminWrite: {},
    keyRotation: {},
  },
}));
let eventHandler: (event: Row, context: Row) => Promise<void>;
mock.module("@hackclub/ari", () => ({
  Ari: {
    webhooks: {
      createHandler: ({ on_event }: Row) => {
        eventHandler = on_event;
        return async () => new Response("ok");
      },
    },
  },
}));
process.env.FEATURE_SUBMISSIONS = "true";
const realJournalFetch = await import("@/lib/journal-fetch");
let journalFetch: Awaited<ReturnType<typeof realJournalFetch.fetchJournal>> = {
  ok: true,
  markdown: "Day 1: soldered the charger, 2h.",
};
mock.module("@/lib/journal-fetch", () => ({
  ...realJournalFetch,
  fetchJournal: async () => journalFetch,
}));
const { submitProjectAction } = await import("@/app/actions/submissions");
const platformMock = await import("@/lib/review-platform");
mock.module("@/lib/review-platform", () => ({ ...platformMock, isReviewEnabled: () => true }));
process.env.FEATURE_ARI = "true";
process.env.ARI_PROGRAM_ID = "isolated";
process.env.ARI_SIGNING_SECRET = "isolated";
const { POST } = await import("@/app/api/webhooks/ari/route");
process.env.ARI_WEBHOOK_SECRET = "isolated-test-only";
await POST(new Request("https://example.test/unused", { method: "POST" }));
mock.module("@/lib/review-platform", () => platformMock);

function submitHardware(projectId: string, journalHours: string) {
  const form = new FormData();
  form.set("projectId", projectId);
  form.set("journalHours", journalHours);
  return submitProjectAction(undefined, form);
}
function submit(projectId: string) {
  const form = new FormData();
  form.set("projectId", projectId);
  return submitProjectAction(undefined, form);
}
function event(
  eventName: string,
  deliveryId: string,
  externalId = "s1",
  review: Row = {},
) {
  return eventHandler(
    {
      event: eventName,
      external_id: externalId,
      id: "ari-1",
      review: { note_to_maker: "Reviewed", ...review },
    },
    { delivery_id: deliveryId },
  );
}
function seed(overrides: Row = {}) {
  submissions.push({
    id: "s1",
    createdAt: new Date(Date.UTC(2026, 8, 10, 12 + submissions.length)),
    userId: "maker",
    projectId: "p1",
    title: "Fixture",
    status: "SUBMITTED",
    creditsAwarded: null,
    hackatimeHours: 2,
    hackatimeSourceUid: "ht-maker",
    hackatimeSourceProjects: ["source-1"],
    hackatimeSourceStartDate: "2026-09-01",
    hackatimeWaived: false,
    ariSubmissionId: null,
    ...overrides,
  });
}
beforeEach(() => {
  createFailure = null;
  submissions = [];
  journalFetch = { ok: true, markdown: "Day 1: soldered the charger, 2h." };
  deliveries = new Set();
  ledger = [];
  balance = 0;
  nextId = 0;
  tail = Promise.resolve();
  audits = [];
  linkedUserIds = new Set(["maker", "mate"]);
  secondsPerHackatimeProject = 7200;
  journalEntries = [];
  projects = Array.from({ length: 7 }, (_, i) => ({
    id: `p${i + 1}`,
    userId: "maker",
    title: `Project ${i + 1}`,
    description: "Fixture",
    githubUrl: "https://example.test/code",
    demoUrl: "https://example.test/demo",
    journalUrl: null as string | null,
    hackatimeProjects: [`source-${i + 1}`],
    thumbnailUrl: "https://example.test/image",
    members: [
      {
        id: `pm${i + 1}`,
        projectId: `p${i + 1}`,
        userId: "maker",
        role: "OWNER",
      },
    ],
  }));
  claims = projects.map((p) => ({
    id: `c${p.id}`,
    userId: "maker",
    projectId: p.id,
  }));
  journalEntries = [
    ...projects.map((p) => ({
      id: `j${p.id}`,
      userId: "maker",
      projectId: p.id,
      title: "Build log",
      content: "shipping",
      capturedSeconds: 0,
    })),
  ];
});

describe("submission accounting (isolated)", () => {
  test("concurrent duplicate submits create only one row", async () => {
    await Promise.all([submit("p1"), submit("p1")]);
    expect(submissions).toHaveLength(1);
  });
  test("a fraud review project cannot be resubmitted", async () => {
    seed({ status: "FRAUD_REVIEW", projectId: "p1" });
    const result = await submit("p1");
    expect(result?.error).toBe("This project is already under review.");
    expect(submissions).toHaveLength(1);
  });
  test("a project ari rejected can be resubmitted", async () => {
    seed({ status: "REJECTED", projectId: "p1", ariDecision: "rejected" });
    const result = await submit("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions).toHaveLength(2);
  });
  test("a project staff returned can be resubmitted", async () => {
    seed({ ...changesRequestedData(new Date()), projectId: "p1" });
    const result = await submit("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions).toHaveLength(2);
    expect(submissions[1]!.status).toBe("SUBMITTED");
  });
  test("nul characters in the note, description and journal are stripped before the insert", async () => {
    projects[0]!.track = "hardware";
    projects[0]!.journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    journalFetch = { ok: true, markdown: "Day 1\u0000: soldered it." };
    const form = new FormData();
    form.set("projectId", "p1");
    form.set("noteForReviewer", "pasted\u0000 note");
    form.set("description", "Fixture\u0000 text");
    const result = await submitProjectAction(undefined, form);
    expect(result?.error).toBeUndefined();
    const row = submissions[0]!;
    expect(row.noteForReviewer).toBe("pasted note");
    expect(row.journalMarkdown).toBe("Day 1: soldered it.");
    expect(projects[0]!.description).toBe("Fixture text");
    expect(JSON.stringify(submissions)).not.toContain("\\u0000");
  });
  test("a postgres invalid text error becomes a clear message", async () => {
    createFailure = Object.assign(new Error("boom"), {
      code: "P2039",
      meta: { driverAdapterError: { cause: { originalCode: "22021" } } },
    });
    const result = await submit("p1");
    expect(result?.error).toContain("character we can't save");
    expect(submissions).toHaveLength(0);
  });
  test("a team submit creates a row for every member, led by the submitter", async () => {
    projects[0]!.members.push({ id: "pm-mate", projectId: "p1", userId: "mate", role: "MEMBER" });
    claims.push({ id: "c-mate", userId: "mate", projectId: "p1" });
    const result = await submit("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions.map((row) => [row.userId, row.teamLeadSubmissionId])).toEqual([
      ["maker", null],
      ["mate", submissions[0]!.id],
    ]);
    expect(submissions[1]!.hackatimeSourceUid).toBe("ht-mate");
  });
  test("a teammate who is not ready blocks the whole team and is named", async () => {
    projects[0]!.members.push({ id: "pm-mate", projectId: "p1", userId: "mate", role: "MEMBER" });
    claims.push({ id: "c-mate", userId: "mate", projectId: "p1" });
    linkedUserIds.delete("mate");
    const result = await submit("p1");
    expect(result?.error).toContain("Your teammate");
    expect(result?.error).toContain("Link your Hackatime account");
    expect(submissions).toHaveLength(0);
  });
  test("a teammate already under review for the project is left out, not blocking", async () => {
    projects[0]!.members.push({ id: "pm-mate", projectId: "p1", userId: "mate", role: "MEMBER" });
    claims.push({ id: "c-mate", userId: "mate", projectId: "p1" });
    seed({ id: "mate-open", userId: "mate", hackatimeSourceUid: "ht-mate" });
    const result = await submit("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions.filter((row) => row.userId === "mate")).toHaveLength(1);
  });
  test("under two hours tracked cannot be submitted", async () => {
    secondsPerHackatimeProject = 7199;
    const result = await submit("p1");
    expect(result?.error).toContain("at least 2 hours");
    expect(result?.error).toContain("1h 59m");
    expect(submissions).toHaveLength(0);
  });
  test("exactly two hours tracked can be submitted", async () => {
    secondsPerHackatimeProject = 7200;
    expect((await submit("p1"))?.error).toBeUndefined();
    expect(submissions).toHaveLength(1);
  });
  test("software still needs hackatime", async () => {
    linkedUserIds.delete("maker");
    expect((await submit("p1"))?.error).toContain("Link your Hackatime account");
    expect(submissions).toHaveLength(0);
  });
  test("hardware cannot ship without a journal entry with a Lapse attached", async () => {
    projects[0]!.track = "hardware";
    expect((await submit("p1"))?.error).toContain("journal entry with a Lapse timelapse");
    expect(submissions).toHaveLength(0);
  });
  test("hardware refuses a journal link that is not a markdown file on github", async () => {
    projects[0]!.track = "hardware";
    const formData = new FormData();
    formData.set("projectId", "p1");
    formData.set("journalUrl", "https://example.test/notes");
    expect((await submitProjectAction(undefined, formData))?.error).toContain("journal.md");
    expect(submissions).toHaveLength(0);
  });
  test("hardware ships without hackatime and the reviewer sets the hours", async () => {
    projects[0]!.track = "hardware";
    projects[0]!.journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    projects[0]!.hackatimeProjects = [];
    claims = claims.filter((claim) => claim.projectId !== "p1");
    const result = await submitHardware("p1", "6.5");
    expect(result?.error).toBeUndefined();
    expect(submissions[0]).toMatchObject({
      hackatimeWaived: true,
      hackatimeHours: null,
      journalHours: 6.5,
      journalUrl: "https://github.com/you/lamp/blob/main/journal.md",
      journalMarkdown: "Day 1: soldered the charger, 2h.",
    });
    expect(submissions[0]!.journalFetchedAt).toBeInstanceOf(Date);
    expect(submissions[0]!.hackatimeSourceUid).toBeUndefined();
  });
  test("hardware without hackatime has to say how many hours its journal covers", async () => {
    projects[0]!.track = "hardware";
    projects[0]!.journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    projects[0]!.hackatimeProjects = [];
    claims = claims.filter((claim) => claim.projectId !== "p1");
    expect((await submit("p1"))?.error).toContain("how many hours");
    expect((await submitHardware("p1", "lots"))?.error).toContain("number");
    expect((await submitHardware("p1", "0"))?.error).toContain("how many hours");
    expect(submissions).toHaveLength(0);
  });
  test("hardware with an empty journal.md is refused", async () => {
    projects[0]!.track = "hardware";
    projects[0]!.journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    journalFetch = { ok: false, error: "Your journal.md is empty." };
    expect((await submitHardware("p1", "4"))?.error).toContain("empty");
    expect(submissions).toHaveLength(0);
  });
  test("hardware with hackatime may leave journal hours blank", async () => {
    projects[0]!.track = "hardware";
    projects[0]!.journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    expect((await submit("p1"))?.error).toBeUndefined();
    expect(submissions[0]).toMatchObject({ journalHours: null, journalMarkdown: "Day 1: soldered the charger, 2h." });
  });
  test("a waived hardware row does not read as an unverified legacy source", async () => {
    seed({
      id: "hardware",
      projectId: "p7",
      hackatimeWaived: true,
      hackatimeSourceUid: null,
      hackatimeSourceProjects: [],
      hackatimeSourceStartDate: null,
    });
    expect((await submit("p2"))?.error).toBeUndefined();
  });
  test("pending limit is checked while holding the user lock", async () => {
    await Promise.all(projects.map((p) => submit(p.id)));
    expect(submissions).toHaveLength(5);
  });
  test("distinct projects cannot reserve the same underlying time", async () => {
    projects[1]!.hackatimeProjects = ["source-1"];
    await Promise.all([submit("p1"), submit("p2")]);
    expect(submissions).toHaveLength(1);
    expect(submissions[0]!.hackatimeSourceProjects).toEqual(["source-1"]);
    expect(submissions[0]!.hackatimeSourceUid).toBe("ht-maker");
  });
  test("a partial overlap still locks: one shared project blocks the set", async () => {
    projects[0]!.hackatimeProjects = ["source-1", "source-2"];
    await submit("p1");
    projects[1]!.hackatimeProjects = ["source-2", "source-3"];
    expect((await submit("p2"))?.error).toBeDefined();
    expect(submissions).toHaveLength(1);
  });
  test("disjoint sets on one account do not conflict", async () => {
    projects[0]!.hackatimeProjects = ["source-1"];
    await submit("p1");
    projects[1]!.hackatimeProjects = ["source-2"];
    expect((await submit("p2"))?.error).toBeUndefined();
    expect(submissions).toHaveLength(2);
  });
  test("tracked time with no journal entry is still submitted", async () => {
    const result = await submit("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions).toHaveLength(1);
    expect(submissions[0]!.hackatimeHours).toBe(2);
  });
  test("a fully journaled total submits the same live total", async () => {
    journalEntries.push({
      userId: "maker",
      projectId: "p1",
      capturedSeconds: 7200,
    });
    const result = await submit("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions).toHaveLength(1);
    expect(submissions[0]!.hackatimeHours).toBe(2);
  });
  test("editing a project cannot release an accepted source snapshot", async () => {
    seed({ status: "ACCEPTED", creditsAwarded: 20 });
    projects[0]!.hackatimeProjects = ["renamed"];
    projects[1]!.hackatimeProjects = ["source-1"];
    expect((await submit("p2"))?.error).toBeDefined();
    expect(submissions).toHaveLength(1);
  });
  test("legacy active rows with unknown original sources fail closed", async () => {
    seed({
      hackatimeSourceUid: null,
      hackatimeSourceProjects: [],
      hackatimeSourceStartDate: null,
    });
    expect((await submit("p2"))?.error).toBeDefined();
    expect(submissions).toHaveLength(1);
  });
  test("distinct concurrent reset deliveries reverse credits only once", async () => {
    seed({ status: "ACCEPTED", creditsAwarded: 20, ariSubmissionId: "ari-1" });
    balance = 20;
    await Promise.all([
      event("review.reverted", "reset-a"),
      event("review.requeued", "reset-b"),
    ]);
    expect(balance).toBe(0);
    expect(ledger.map((l) => l.amount)).toEqual([-20]);
    expect(deliveries.size).toBe(2);
  });
  test("a repeated delivery is acknowledged without changing credits", async () => {
    seed();
    await Promise.all([
      event("review.approved", "approval-a"),
      event("review.approved", "approval-a"),
    ]);
    expect(balance).toBe(20);
    expect(ledger).toHaveLength(1);
  });
  test("approval and reset serialize to consistent state and ledger", async () => {
    seed({ ariSubmissionId: "ari-1" });
    await Promise.all([
      event("review.approved", "approval-a", "s1", { approved_hours: 2 }),
      event("review.reverted", "reset-a"),
    ]);
    expect(balance).toBe(submissions[0]!.creditsAwarded ?? 0);
    expect(ledger.reduce((sum, row) => sum + row.amount, 0)).toBe(balance);
  });
  test("reset after rejection reopens the submission without changing credits", async () => {
    seed({ status: "REJECTED", ariSubmissionId: "ari-1" });
    await event("review.requeued", "requeue-a");
    expect(submissions[0]!.status).toBe("SUBMITTED");
    expect(balance).toBe(0);
    expect(ledger).toHaveLength(0);
  });
  for (const reset of ["review.requeued", "review.reverted"]) {
    test(`${reset} quarantines an older rejected attempt without blocking its replacement`, async () => {
      seed({ status: "REJECTED", ariSubmissionId: "ari-1" });
      seed({ id: "s2", projectId: "p2" });
      await event(reset, "old-reset");
      expect(submissions[0]!.status).toBe("REJECTED");
      expect(submissions[0]!.reviewReason).toMatch(/quarantin/i);
      expect(submissions[0]!.reviewedAt).toBeInstanceOf(Date);
      await event("review.approved", "stale-approval", "s2");
      expect(submissions[1]!.status).toBe("ACCEPTED");
      expect(balance).toBe(20);
      expect(ledger.map((entry) => entry.submissionId)).toEqual(["s2"]);
    });
  }
  test("conflicting resets reverse a legacy award once, preserving debt and the replacement", async () => {
    seed({ status: "ACCEPTED", creditsAwarded: 20, ariSubmissionId: "ari-1" });
    seed({ id: "s2", projectId: "p2", userId: "new-owner" });
    balance = 5;
    await Promise.all([
      event("review.reverted", "reset-a"),
      event("review.requeued", "reset-b"),
    ]);
    expect(submissions[0]!.status).toBe("REJECTED");
    expect(submissions[0]!.creditsAwarded).toBeNull();
    expect(submissions[1]!.status).toBe("SUBMITTED");
    expect(balance).toBe(-15);
    expect(ledger.map((entry) => entry.amount)).toEqual([-20]);
  });
  test("unknown-source reset reverses credits but stays quarantined", async () => {
    seed({ status: "ACCEPTED", creditsAwarded: 20, hackatimeSourceUid: null });
    balance = 20;
    await event("review.requeued", "legacy-reset");
    expect(submissions[0]!.status).toBe("REJECTED");
    expect(submissions[0]!.reviewReason).toMatch(/source verified/i);
    expect(balance).toBe(0);
  });
  test("a revert leaves changes requested and the new ship earns the new net award", async () => {
    seed({ status: "ACCEPTED", creditsAwarded: 20, ariSubmissionId: "ari-1" });
    balance = 20;
    await event("review.reverted", "reset-a");
    expect(submissions[0]!.status).toBe("REJECTED");
    expect(submissions[0]!.ariDecision).toBe("changes");
    await event("review.approved", "late-approval", "s1", { approved_hours: 2 });
    expect(submissions[0]!.status).toBe("REJECTED");
    expect(balance).toBe(0);
    seed({ id: "s2", projectId: "p1" });
    await event("review.approved", "approval-b", "s2", { approved_hours: 2 });
    expect(submissions[1]!.status).toBe("ACCEPTED");
    expect(balance).toBe(20);
    expect(ledger.map((entry) => entry.amount)).toEqual([-20, 20]);
  });
  test("Ari approval quarantines a source already accepted on another project", async () => {
    seed();
    seed({ id: "s2", projectId: "p2", status: "ACCEPTED", creditsAwarded: 20 });
    balance = 20;
    await event("review.approved", "approval-a");
    expect(balance).toBe(20);
    expect(submissions[0]!.creditsAwarded).toBeNull();
    expect(submissions[0]!.status).toBe("REJECTED");
    expect(submissions[0]!.reviewReason).toBeTruthy();
    expect(
      audits.filter((a) => a.action === "SUBMISSION_APPROVAL_QUARANTINED"),
    ).toHaveLength(1);
  });

  test("awards on the reviewer's approved hours, not our own snapshot", async () => {
    seed();
    await event("review.approved", "deflated", "s1", { approved_hours: 1 });
    expect(submissions[0]!.creditsAwarded).toBe(10);
    expect(balance).toBe(10);
    expect(submissions[0]!.ariApprovedHours).toBe(1);
  });

  test("derives hours from approved_minutes when approved_hours is absent", async () => {
    seed();
    await event("review.approved", "minutes", "s1", { approved_minutes: 90 });
    expect(submissions[0]!.creditsAwarded).toBe(15);
  });

  test("a reviewer approving zero hours awards nothing", async () => {
    seed();
    await event("review.approved", "zero", "s1", { approved_hours: 0 });
    expect(submissions[0]!.creditsAwarded).toBe(0);
    expect(balance).toBe(0);
  });

  test("falls back to our snapshot when Ari sends no figure at all", async () => {
    seed();
    await event("review.approved", "nofigure");
    expect(submissions[0]!.creditsAwarded).toBe(20);
    expect(submissions[0]!.ariApprovedHours).toBeNull();
  });

  function auditFor(action: string) {
    return audits.filter((a) => a.action === action);
  }

  test("a redelivery of the same approval stays a total no-op", async () => {
    seed();
    await event("review.approved", "repeat", "s1", { approved_hours: 2 });
    const afterFirst = audits.length;
    await event("review.approved", "repeat", "s1", { approved_hours: 2 });
    expect(audits).toHaveLength(afterFirst);
    expect(auditFor("SUBMISSION_APPROVAL_ALREADY_SETTLED")).toHaveLength(0);
    expect(balance).toBe(20);
    expect(ledger).toHaveLength(1);
  });

  test("a new approval on a settled submission is surfaced, not swallowed", async () => {
    seed({ status: "ACCEPTED", creditsAwarded: 20, ariSubmissionId: "ari-1" });
    balance = 20;
    await event("review.approved", "genuine-second", "s1", {
      approved_hours: 9,
    });
    const [row] = auditFor("SUBMISSION_APPROVAL_ALREADY_SETTLED");
    expect(row).toBeDefined();
    expect(row!.entityId).toBe("s1");
    expect(row!.description).toContain("Fixture");
    expect(row!.afterValue).toMatchObject({
      deliveryId: "genuine-second",
      creditsAwarded: 20,
      approvedHours: 9,
    });
    expect(submissions[0]!.status).toBe("ACCEPTED");
    expect(submissions[0]!.creditsAwarded).toBe(20);
    expect(balance).toBe(20);
    expect(ledger).toHaveLength(0);
    expect(auditFor("SUBMISSION_ACCEPTED")).toHaveLength(0);
  });

  test("a no-figure approval on an already-sent submission refuses and blames Ari", async () => {
    seed({ ariSubmissionId: "ari-1" });
    await event("review.approved", "arnofigure");
    expect(balance).toBe(0);
    expect(ledger).toHaveLength(0);
    expect(submissions[0]!.creditsAwarded).toBeNull();
    expect(submissions[0]!.status).toBe("SUBMITTED");
    const [row] = auditFor("SUBMISSION_APPROVAL_WITHOUT_HOURS");
    expect(row).toBeDefined();
    expect(row!.description).toMatch(/data problem on the Ari side/i);
    expect(row!.afterValue).toMatchObject({
      ariSubmissionId: "ari-1",
      approvedHours: null,
    });
    expect(auditFor("SUBMISSION_ACCEPTED")).toHaveLength(0);
  });

  test("a zero-hours approval on an already-sent submission is a decision, not a contract violation", async () => {
    seed({ ariSubmissionId: "ari-1" });
    await event("review.approved", "zero-sent", "s1", { approved_hours: 0 });
    expect(auditFor("SUBMISSION_APPROVAL_WITHOUT_HOURS")).toHaveLength(0);
    expect(submissions[0]!.creditsAwarded).toBe(0);
    expect(balance).toBe(0);
  });

  test("a minutes-only approval on an already-sent submission still pays", async () => {
    seed({ ariSubmissionId: "ari-1" });
    await event("review.approved", "minutes-sent", "s1", {
      approved_minutes: 90,
    });
    expect(auditFor("SUBMISSION_APPROVAL_WITHOUT_HOURS")).toHaveLength(0);
    expect(submissions[0]!.creditsAwarded).toBe(15);
    expect(balance).toBe(15);
  });

  test("shows the maker both numbers rather than quietly restating one", async () => {
    seed();
    await event("review.approved", "shownote", "s1", {
      approved_hours: 1,
      justification: { deflation_reason: "Last two commits are README edits." },
    });
    expect(submissions[0]!.reviewReason).toContain("1h counted (2h tracked)");
    expect(submissions[0]!.reviewReason).toContain("Reviewed");
  });

  test("an unexplained deflation says so instead of passing as normal", async () => {
    seed();
    await event("review.approved", "noreason", "s1", { approved_hours: 1 });
    expect(submissions[0]!.reviewReason).toContain("1h counted (2h tracked)");
    expect(submissions[0]!.reviewReason).toContain("didn't say why");
  });

  test("an explained deflation does not claim the reviewer said nothing", async () => {
    seed();
    await event("review.approved", "hasreason", "s1", {
      approved_hours: 1,
      justification: { deflation_reason: "Cut for README-only commits." },
    });
    expect(submissions[0]!.reviewReason).not.toContain("didn't say why");
  });

  test("a blank justification counts as no reason given", async () => {
    seed();
    await event("review.approved", "blankreason", "s1", {
      approved_hours: 1,
      justification: { deflation_reason: "   " },
    });
    expect(submissions[0]!.reviewReason).toContain("didn't say why");
  });

  test("manual review is removed: Ari owns the review flow", async () => {
    const review = await import("@/app/actions/review");
    expect(Object.keys(review).length).toBe(0);
  });
  test("rescinding is removed: the server action no longer exists", async () => {
    const actions = await import("@/app/actions/submissions");
    expect(
      (actions as Record<string, unknown>).rescindSubmissionAction,
    ).toBeUndefined();
  });
});

describe("shipping an approved project again", () => {
  function shipAgain(projectId: string) {
    const form = new FormData();
    form.set("projectId", projectId);
    form.set("progressAttested", "true");
    return submitProjectAction(undefined, form);
  }
  function approvedShip(overrides: Row = {}) {
    seed({ status: "ACCEPTED", creditsAwarded: 20, ariApprovedHours: 2, ...overrides });
  }

  test("without the progress tick it is refused", async () => {
    approvedShip();
    secondsPerHackatimeProject = 18000;
    const result = await submit("p1");
    expect(result?.error).toContain("Tick the box");
    expect(submissions).toHaveLength(1);
  });
  test("the tick alone is not enough without two new hours", async () => {
    approvedShip();
    secondsPerHackatimeProject = 14399;
    const result = await shipAgain("p1");
    expect(result?.error).toContain("at least 2 new hours");
    expect(result?.error).toContain("1h 59m");
    expect(submissions).toHaveLength(1);
  });
  test("with the tick and new hours it records only the new hours", async () => {
    approvedShip();
    secondsPerHackatimeProject = 18000;
    const result = await shipAgain("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions).toHaveLength(2);
    const reship = submissions[1]!;
    expect(reship.status).toBe("SUBMITTED");
    expect(reship.hackatimeHours).toBe(3);
    expect(reship.reshipBaselineHours).toBe(2);
    expect(reship.progressAttestedAt).toBeInstanceOf(Date);
  });
  test("a staff-returned reship can be shipped again after an approved ship", async () => {
    approvedShip();
    seed({ ...changesRequestedData(new Date()), id: "s2", hackatimeHours: 3 });
    secondsPerHackatimeProject = 18000;
    const result = await shipAgain("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions).toHaveLength(3);
    expect(submissions[2]!.status).toBe("SUBMITTED");
  });
  test("a first ship never carries a baseline, ticked or not", async () => {
    const result = await shipAgain("p1");
    expect(result?.error).toBeUndefined();
    expect(submissions[0]!.reshipBaselineHours).toBeUndefined();
    expect(submissions[0]!.progressAttestedAt).toBeUndefined();
    expect(submissions[0]!.hackatimeHours).toBe(2);
  });
  test("a second ship cannot start while one is still in review", async () => {
    approvedShip();
    seed({ id: "s2", reshipBaselineHours: 2, hackatimeHours: 3 });
    secondsPerHackatimeProject = 36000;
    const result = await shipAgain("p1");
    expect(result?.error).toBe("This project is already under review.");
    expect(submissions).toHaveLength(2);
  });
  test("the baseline grows with every approved ship", async () => {
    approvedShip();
    approvedShip({ id: "s2", hackatimeHours: 3, ariApprovedHours: 3, reshipBaselineHours: 2 });
    secondsPerHackatimeProject = 21600;
    expect((await shipAgain("p1"))?.error).toContain("at least 2 new hours");
    secondsPerHackatimeProject = 27000;
    expect((await shipAgain("p1"))?.error).toBeUndefined();
    expect(submissions[2]!.hackatimeHours).toBe(2.5);
    expect(submissions[2]!.reshipBaselineHours).toBe(5);
  });
  test("a permanently rejected project cannot be shipped", async () => {
    projects[0]!.permanentlyRejectedAt = new Date();
    const result = await shipAgain("p1");
    expect(result?.error).toContain("permanently rejected");
    expect(submissions).toHaveLength(0);
  });
  test("a refused submit leaves the project fields untouched", async () => {
    const before = { description: projects[0]!.description, githubUrl: projects[0]!.githubUrl };
    const form = new FormData();
    form.set("projectId", "p1");
    form.set("description", "overwritten while refused");
    form.set("githubUrl", "https://github.com/someone/else");
    form.set("progressAttested", "true");
    projects[0]!.permanentlyRejectedAt = new Date();
    expect((await submitProjectAction(undefined, form))?.error).toContain("permanently rejected");
    expect({ description: projects[0]!.description, githubUrl: projects[0]!.githubUrl }).toEqual(before);
  });
  test("approval pays the new hours even when ari reports the whole total", async () => {
    approvedShip();
    balance = 20;
    seed({ id: "s2", hackatimeHours: 3, reshipBaselineHours: 2 });
    await event("review.approved", "reship-approval", "s2", { approved_hours: 5 });
    expect(submissions[1]!.status).toBe("ACCEPTED");
    expect(submissions[1]!.ariApprovedHours).toBe(3);
    expect(submissions[1]!.creditsAwarded).toBe(30);
    expect(balance).toBe(50);
  });
  test("approval keeps a reviewer's lower figure", async () => {
    approvedShip();
    balance = 20;
    seed({ id: "s2", hackatimeHours: 3, reshipBaselineHours: 2 });
    await event("review.approved", "reship-approval", "s2", { approved_hours: 1 });
    expect(submissions[1]!.creditsAwarded).toBe(10);
    expect(balance).toBe(30);
  });
  test("an old attempt of an approved project cannot ride the reship exemption", async () => {
    approvedShip();
    balance = 20;
    seed({ id: "s2", status: "REJECTED", ariSubmissionId: "ari-1" });
    await event("review.requeued", "old-requeue", "s2");
    expect(submissions[1]!.status).toBe("REJECTED");
    await event("review.approved", "old-approval", "s2", { approved_hours: 2 });
    expect(submissions[1]!.creditsAwarded ?? null).toBeNull();
    expect(balance).toBe(20);
  });
  test("ari cannot approve or reopen a ship of a permanently rejected project", async () => {
    approvedShip();
    balance = 20;
    seed({ id: "s2", hackatimeHours: 3, reshipBaselineHours: 2 });
    projects[0]!.permanentlyRejectedAt = new Date();
    await event("review.approved", "late-approval", "s2", { approved_hours: 3 });
    expect(submissions[1]!.status).toBe("REJECTED");
    expect(submissions[1]!.creditsAwarded ?? null).toBeNull();
    await event("review.requeued", "late-requeue", "s2");
    expect(submissions[1]!.status).toBe("REJECTED");
    expect(balance).toBe(20);
  });
  test("someone else's approved ship on the same source still quarantines a reship", async () => {
    approvedShip();
    approvedShip({ id: "other", userId: "mate" });
    balance = 20;
    seed({ id: "s2", hackatimeHours: 3, reshipBaselineHours: 2 });
    await event("review.approved", "reship-approval", "s2", { approved_hours: 3 });
    expect(submissions[2]!.status).toBe("REJECTED");
    expect(balance).toBe(20);
  });
  test("the same source approved on another project still quarantines a reship", async () => {
    approvedShip({ projectId: "p2" });
    balance = 20;
    seed({ id: "s2", hackatimeHours: 3, reshipBaselineHours: 2 });
    await event("review.approved", "reship-approval", "s2", { approved_hours: 3 });
    expect(submissions[1]!.status).toBe("REJECTED");
    expect(balance).toBe(20);
  });
});
