import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

let projectWhere: unknown = null;
const oldestCreatedAt: Date | null = new Date(
  Date.now() - 5 * 3_600_000 - 60_000,
);

mock.module("@/lib/prisma", () => ({
  prisma: {
    project: {
      count: async (args: unknown) => {
        projectWhere = args;
        return 42;
      },
    },
    submission: {
      findFirst: async () =>
        oldestCreatedAt ? { createdAt: oldestCreatedAt } : null,
    },
  },
}));

const { GET } = await import("./route");
const { resetThesisQueueCache } = await import("@/lib/thesisQueue");

const original = { ...process.env };
const originalFetch = globalThis.fetch;

function request() {
  return new Request("http://localhost/api/v1/queue", {
    headers: {
      "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 250)}`,
    },
  });
}

beforeEach(() => {
  resetThesisQueueCache();
  Object.assign(process.env, {
    FEATURE_THESIS: "true",
    THESIS_URL: "https://thesis.example.test",
    THESIS_PROGRAM_ID: "embassy",
    THESIS_SIGNING_SECRET: "signing-secret",
    THESIS_WEBHOOK_SECRET: "webhook-secret",
  });
});

afterEach(() => {
  process.env = { ...original };
  globalThis.fetch = originalFetch;
});

describe("GET /api/v1/queue", () => {
  it("answers the full shape with live thesis stage counts", async () => {
    globalThis.fetch = (async () =>
      Response.json({
        t1: 4,
        fraud: 2,
        t2: 7,
        t3: 1,
      })) as unknown as typeof fetch;
    const response = await GET(request());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(
      [
        "status",
        "total_projects",
        "project_t1",
        "project_t2",
        "project_t3",
        "fraud_review",
        "oldest_hours",
        "timestamp",
      ].sort(),
    );
    expect(body).toMatchObject({
      status: "success",
      total_projects: 42,
      project_t1: 4,
      fraud_review: 2,
      project_t2: 7,
      project_t3: 1,
      oldest_hours: 5,
    });
    expect(body.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(projectWhere).toEqual({ where: { deletedAt: null } });
  });

  it("keeps answering 200 with null stage counts when thesis is down", async () => {
    globalThis.fetch = (async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    const response = await GET(request());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      total_projects: 42,
      project_t1: null,
      project_t2: null,
      project_t3: null,
      fraud_review: null,
      oldest_hours: 5,
    });
  });

  it("answers null stage counts with blank thesis config", async () => {
    process.env.THESIS_URL = "";
    const response = await GET(request());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.project_t1).toBeNull();
    expect(body.total_projects).toBe(42);
  });
});
