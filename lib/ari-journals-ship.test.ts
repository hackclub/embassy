import { beforeEach, expect, mock, test } from "bun:test";

type Sent = Record<string, unknown>;
const sent: Sent[] = [];
let rejectOn: { field: string; code: string; status: number } | null = null;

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

type UpdateInput = {
  where: { id: string; ariSubmissionId?: null; status?: string };
  data: Partial<typeof row>;
};
const db = {
  submission: {
    findMany: async ({ where }: { where: { teamLeadSubmissionId?: string } }) =>
      where.teamLeadSubmissionId ? [] : [{ ...structuredClone(row), projectId: "proj-1", reshipBaselineHours: null, countedShipIds: [] }],
    findUnique: async () => structuredClone(row),
    updateMany: async ({ where, data }: UpdateInput) => {
      if (where.status && where.status !== row.status) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  },
};

class AriApiError extends Error {
  code?: string;
  status?: number;
  field?: string;
}

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/repoConflict", () => ({
	findRepoConflictMessage: async () => null
}));
mock.module("@hackclub/ari", () => ({
  AriApiError,
  Ari: class {
    ships = {
      create: async (input: Sent) => {
        sent.push(input);
        if (rejectOn) {
          const err = new AriApiError("rejected") as AriApiError;
          err.code = rejectOn.code;
          err.status = rejectOn.status;
          err.field = rejectOn.field;
          rejectOn = null;
          throw err;
        }
        return { id: "ari-1", status: "accepted" as const };
      },
      status: async () => ({
        id: "ari-1",
        external_id: "s1",
        version: 1,
        phase: "review" as const,
        decision: null,
      }),
    };
  },
}));

process.env.FEATURE_ARI = "true";
process.env.ARI_PROGRAM_ID = "isolated";
process.env.ARI_SIGNING_SECRET = "isolated";
process.env.ARI_WEBHOOK_SECRET = "isolated";

const isolatedAriModule = "./review?isolated=fresh";
const { sendSubmissionToReview } = (await import(
  isolatedAriModule
)) as typeof import("./review");

function journal(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "j1",
    userId: "maker",
    projectId: "proj-1",
    title: "Shipped the parser",
    content: "Replaced the tokenizer with a hand-written one.",
    entryDate: new Date("2026-09-14T09:30:00Z"),
    createdAt: new Date("2026-09-14T09:30:00Z"),
    lapses: [],
    capturedSeconds: 4500,
    ...over,
  };
}

beforeEach(() => {
  row.status = "SUBMITTED";
  row.ariSubmissionId = null;
  row.ariPhase = null;
  row.ariDecision = null;
  row.ariSendError = null;
  row.project.journalEntries = [];
  row.projectId = "proj-1";
  sent.length = 0;
  rejectOn = null;
});

test("a ship with no journals sends no journals key and keeps commits only", async () => {
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(sent[0]).not.toHaveProperty("journals");
  expect(sent[0]?.evidence).toEqual(["commits"]);
});

test("the ship names the embassy project so thesis can read its revert shortfall", async () => {
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect((sent[0]?.meta as Record<string, unknown>).project_id).toBe("proj-1");
});

test("journals reach Ari as zero-minute evidence, with devlog claimed because journals were sent", async () => {
  row.project.journalEntries = [journal()];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(sent[0]?.evidence).toEqual(["commits", "devlog"]);
  const journals = sent[0]?.journals as Array<Record<string, unknown>>;
  expect(journals).toHaveLength(1);
  expect(journals[0]).toMatchObject({
    at: new Date("2026-09-14T09:30:00Z"),
    email: "maker@example.test",
    minutes: 0,
    text: "Shipped the parser\n\nReplaced the tokenizer with a hand-written one.",
    markdown: "Shipped the parser\n\nReplaced the tokenizer with a hand-written one.",
  });
});

test("an entry with no capturedSeconds is still sent as zero-minute evidence", async () => {
  row.project.journalEntries = [journal({ capturedSeconds: null })];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(sent[0]?.evidence).toEqual(["commits", "devlog"]);
  const journals = sent[0]?.journals as Array<Record<string, unknown>>;
  expect(journals).toHaveLength(1);
  expect(journals[0]).toHaveProperty("minutes", 0);
});

test("another project's entries never ride along on this ship", async () => {
  row.project.journalEntries = [
    journal({ id: "mine" }),
    journal({ id: "theirs", projectId: "proj-2", content: "Someone else's work." }),
  ];
  await sendSubmissionToReview("s1");
  const journals = sent[0]?.journals as Array<Record<string, unknown>>;
  expect(journals).toHaveLength(1);
  expect(JSON.stringify(journals)).not.toContain("Someone else");
  expect(String((sent[0]?.meta as Record<string, unknown>).journals_note)).toContain(
    "other_project=1",
  );
});

test("another user's entry on this project is not sent", async () => {
  row.project.journalEntries = [
    journal({ id: "mine" }),
    journal({ id: "theirs", userId: "someone-else", content: "Not the maker's words." }),
  ];
  await sendSubmissionToReview("s1");
  const journals = sent[0]?.journals as Array<Record<string, unknown>>;
  expect(journals).toHaveLength(1);
  expect(JSON.stringify(journals)).not.toContain("Not the maker");
  expect(String((sent[0]?.meta as Record<string, unknown>).journals_note)).toContain(
    "other_user=1",
  );
});

test("an Ari journals rejection costs the journals, not the ship", async () => {
  row.project.journalEntries = [journal()];
  rejectOn = { field: "journals[3].minutes", code: "invalid_payload", status: 422 };
  const result = await sendSubmissionToReview("s1");

  expect(result).toEqual({ ok: true, ariId: "ari-1", updated: false, duplicate: false });
  expect(sent).toHaveLength(2);
  expect(sent[0]).toHaveProperty("journals");
  expect(sent[1]).not.toHaveProperty("journals");
  expect(sent[1]?.evidence).toEqual(["commits"]);
  expect(sent[1]?.repo_url).toBe("https://example.test/code");
  expect(sent[1]?.hackatime_projects).toEqual(["original-project"]);
  const meta = sent[1]?.meta as Record<string, unknown>;
  expect(String(meta.journals_note)).toContain("Ari rejected the journal entries");
  expect(String(meta.journals_note)).toContain("journals[3].minutes");
  expect(row.ariSendError).toBeNull();
});

test("a rejection on a field we did not add still fails the ship", async () => {
  row.project.journalEntries = [journal()];
  rejectOn = { field: "hackatime_projects", code: "invalid_payload", status: 422 };

  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(false);
  expect(sent).toHaveLength(1);
  expect(row.ariSendError).toContain("hackatime_projects");
  expect(row.ariSendError).toContain("HTTP 422");
  expect(row.ariSubmissionId).toBeNull();
});

test("a journals 422 is not retried a second time without journals", async () => {
  row.project.journalEntries = [journal()];
  rejectOn = { field: "journals", code: "invalid_payload", status: 422 };
  const result = await sendSubmissionToReview("s1");
  expect(sent).toHaveLength(2);
  expect(result.ok).toBe(true);
});

test("a journal.md snapshot never pushes the ship past the 200 journal limit", async () => {
  const snapshot = {
    journalHours: 3,
    journalUrl: "https://example.test/journal.md",
    journalMarkdown: "# notes\n\nbuilt the thing",
    journalFetchedAt: new Date("2026-09-15T00:00:00Z"),
  };
  Object.assign(row, snapshot);
  try {
    row.project.journalEntries = Array.from({ length: 250 }, (_, i) =>
      journal({
        id: `j${i}`,
        entryDate: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000),
      }),
    );
    expect((await sendSubmissionToReview("s1")).ok).toBe(true);
    const journals = sent[0]?.journals as Array<{ text: string }>;
    expect(journals).toHaveLength(200);
    expect(journals.some((entry) => entry.text.includes("journal.md"))).toBe(true);
  } finally {
    for (const key of Object.keys(snapshot)) delete (row as Record<string, unknown>)[key];
  }
});

test("the payload carries no journal entry from another maker or project", async () => {
  row.project.journalEntries = [
    journal({ id: "a", projectId: "proj-1", userId: "maker" }),
    journal({ id: "b", projectId: "proj-2", userId: "maker" }),
    journal({ id: "c", projectId: "proj-1", userId: "other" }),
    journal({ id: "d", projectId: null, userId: "maker" }),
  ];
  await sendSubmissionToReview("s1");
  const journals = sent[0]?.journals as Array<{ text: string }>;
  expect(journals).toHaveLength(1);
  expect(journals[0]?.text).toContain("Shipped the parser");
});