import { beforeEach, expect, mock, test } from "bun:test";

type Call = { platform: string; op: string };
const calls: Call[] = [];

const row = {
  id: "s1",
  userId: "maker",
  projectId: "proj-1",
  title: "Fixture",
  description: "Fixture",
  noteForReviewer: null,
  hackatimeHours: 2,
  status: "SUBMITTED",
  creditsAwarded: null as number | null,
  hackatimeSourceUid: "original-uid",
  hackatimeSourceProjects: ["original-project"],
  hackatimeSourceStartDate: "2026-09-01",
  createdAt: new Date("2026-09-20T00:00:00Z"),
  ariSubmissionId: null as string | null,
  reviewPlatform: null as string | null,
  reviewSequence: null as number | null,
  ariPhase: null as string | null,
  ariDecision: null as string | null,
  ariSendError: null as string | null,
  user: {
    email: "maker@example.test",
    displayName: "Maker",
    slackId: "U_TEST",
    hackatimeUid: "new-uid",
  },
  project: {
    title: "Renamed",
    description: "Changed",
    githubUrl: "https://example.test/code",
    demoUrl: "https://example.test/demo",
    thumbnailUrl: "https://example.test/image",
    hackatimeProjects: ["renamed-project"],
    aiDeclaration: null,
    flaggedAt: null,
    flaggedReason: null,
    journalEntries: [] as Array<Record<string, unknown>>,
  },
};

const db = {
  submission: {
    findMany: async () => [],
    findUnique: async () => structuredClone(row),
    updateMany: async ({
      where,
      data,
    }: {
      where: { status?: string };
      data: Partial<typeof row>;
    }) => {
      if (where.status && where.status !== row.status) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  },
};

class AriApiError extends Error {
  code?: string;
}

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/repoConflict", () => ({
  findRepoConflictMessage: async () => null,
}));
mock.module("@hackclub/ari", () => ({
  AriApiError,
  Ari: class {
    ships: Record<string, unknown>;
    constructor(options: { baseUrl?: string }) {
      const platform = options.baseUrl ? "thesis" : "ari";
      this.ships = {
        create: async () => {
          calls.push({ platform, op: "create" });
          return {
            id: platform === "thesis" ? "TH-1" : "ari-1",
            status: "accepted",
          };
        },
        withdraw: async () => {
          calls.push({ platform, op: "withdraw" });
          return { status: "withdrawn", id: "old" };
        },
        status: async () => ({
          id: platform === "thesis" ? "TH-1" : "ari-1",
          external_id: "s1",
          version: 1,
          phase: "review",
          decision: null,
        }),
      };
    }
  },
}));

const isolatedModule = "./review?isolated=send";
const { sendSubmissionToReview } = (await import(
  isolatedModule
)) as typeof import("./review");

function configure(thesis: boolean, ari: boolean): void {
  process.env.FEATURE_THESIS = thesis ? "true" : "false";
  process.env.THESIS_URL = "https://thesis.example.test";
  process.env.THESIS_PROGRAM_ID = "thesis-program";
  process.env.THESIS_SIGNING_SECRET = "thesis-signing";
  process.env.THESIS_WEBHOOK_SECRET = "thesis-webhook";
  process.env.FEATURE_ARI = ari ? "true" : "false";
  process.env.ARI_PROGRAM_ID = "ari-program";
  process.env.ARI_SIGNING_SECRET = "ari-signing";
  process.env.ARI_WEBHOOK_SECRET = "ari-webhook";
}

beforeEach(() => {
  calls.length = 0;
  Object.assign(row, {
    status: "SUBMITTED",
    creditsAwarded: null,
    ariSubmissionId: null,
    reviewPlatform: null,
    reviewSequence: 4,
    ariPhase: null,
    ariDecision: null,
    ariSendError: null,
  });
});

test("a new ship goes to thesis only when thesis is configured, and is stamped with it", async () => {
  configure(true, true);
  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(true);
  expect(calls).toEqual([{ platform: "thesis", op: "create" }]);
  expect(row.reviewPlatform).toBe("thesis");
  expect(row.ariSubmissionId).toBe("TH-1");
  expect(row.reviewSequence).toBeNull();
});

test("ari is used only while thesis is off", async () => {
  configure(false, true);
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(calls).toEqual([{ platform: "ari", op: "create" }]);
  expect(row.reviewPlatform).toBe("ari");
});

test("nothing is sent when neither platform is configured", async () => {
  configure(false, false);
  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(false);
  expect(calls).toEqual([]);
});

test("an open ship still in ari is withdrawn there and restarted in thesis", async () => {
  configure(true, true);
  Object.assign(row, {
    ariSubmissionId: "ari-9",
    reviewPlatform: null,
    ariPhase: "review",
  });
  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(true);
  expect(calls).toEqual([
    { platform: "ari", op: "withdraw" },
    { platform: "thesis", op: "create" },
  ]);
  expect(row.reviewPlatform).toBe("thesis");
  expect(row.ariSubmissionId).toBe("TH-1");
});
