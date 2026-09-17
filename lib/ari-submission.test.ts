import { beforeEach, expect, mock, test } from "bun:test";

// Run separately from submission-accounting.test.ts: Bun module mocks are global.
let payload: Record<string, unknown> | undefined;
let afterSend: (() => void) | undefined;
let afterStatus: (() => void) | undefined;
const row = {
  id: "s1", userId: "maker", title: "Fixture", description: "Fixture", noteForReviewer: null,
  hackatimeHours: 2, status: "SUBMITTED", creditsAwarded: null,
  hackatimeSourceUid: "original-uid", hackatimeSourceProject: "original-project", hackatimeSourceStartDate: "2026-09-01",
  ariSubmissionId: null as string | null, ariPhase: null as string | null, ariDecision: null as string | null,
  user: { email: "maker@example.test", name: "Maker", slackId: "U_TEST", hackatimeUid: "new-uid" },
  project: { title: "Renamed", description: "Changed", githubUrl: "https://example.test/code", demoUrl: "https://example.test/demo", thumbnailUrl: "https://example.test/image" as string | null, hackatimeProject: "renamed-project", aiDeclaration: null,
    journalEntries: [
      { lapseEvidence: [
        { id: "lapse-a", title: "Morning build", playbackUrl: "https://lapse.test/watch/lapse-a", thumbnailUrl: "https://lapse.test/thumb/lapse-a.jpg", recordedAt: 1_700_000_000_000, duration: 600, hackatimeProject: null },
      ] },
      { lapseEvidence: null },
    ] as Array<{ lapseEvidence: unknown }>,
  },
};
type Input = { where: { id: string; ariSubmissionId?: null; status?: string }; data: Partial<typeof row> };
const db = {
  submission: {
    findUnique: async () => structuredClone(row),
    update: async ({ data }: Input) => Object.assign(row, data),
    updateMany: async ({ where, data }: Input) => {
      if ((where.status && where.status !== row.status) || (where.ariSubmissionId === null && row.ariSubmissionId !== null)) return { count: 0 };
      Object.assign(row, data); return { count: 1 };
    },
  },
};
mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@hackclub/ari", () => ({
  AriApiError: class extends Error {},
  Ari: class { ships = {
    create: async (input: Record<string, unknown>) => { payload = input; afterSend?.(); return { id: "ari-1", status: "accepted" as const }; },
    status: async () => { afterStatus?.(); return { id: "ari-1", external_id: "s1", version: 1, phase: "processing" as const, decision: null }; },
  }; },
}));
process.env.FEATURE_ARI = "true";
process.env.ARI_PROGRAM_ID = "isolated";
process.env.ARI_SIGNING_SECRET = "isolated";
process.env.ARI_WEBHOOK_SECRET = "isolated";
const { lapseLinksFromJournals, sendSubmissionToAri } = await import("./ari");
beforeEach(() => {
  row.status = "SUBMITTED"; row.ariSubmissionId = null; row.ariPhase = null; row.ariDecision = null;
  payload = undefined; afterSend = undefined; afterStatus = undefined;
});
test("Ari receives the immutable accounted source, not edited project/profile links", async () => {
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(payload?.hackatime_projects).toEqual(["original-project"]);
  expect((payload?.maker as Record<string, unknown>)?.hackatime_id).toBe("original-uid");
});
test("the stored phase comes from Ari's own status, not a hardcoded guess", async () => {
  await sendSubmissionToAri("s1");
  expect(row.ariPhase).toBe("processing");
});
test("a webhook phase that lands during the create→status window is preserved", async () => {
  // A real webhook sets the Ari ID before the late create response is stored.
  afterStatus = () => { row.ariSubmissionId = "ari-1"; row.ariPhase = "reviewed"; row.ariDecision = "approved"; };
  await sendSubmissionToAri("s1");
  expect(row.ariPhase).toBe("reviewed");
  expect(row.ariDecision).toBe("approved");
});
test("a late create response cannot overwrite the webhook's reviewed phase", async () => {
  afterSend = () => { row.status = "ACCEPTED"; row.ariSubmissionId = "ari-1"; row.ariPhase = "reviewed"; row.ariDecision = "approved"; };
  await sendSubmissionToAri("s1");
  expect(row.ariPhase).toBe("reviewed");
  expect(row.ariDecision).toBe("approved");
});
test("dev allows a missing thumbnail and falls back to a placeholder URL", async () => {
  row.project.thumbnailUrl = null;
  const result = await sendSubmissionToAri("s1");
  if (process.env.NODE_ENV === "production") {
    expect(result.ok).toBe(false);
    expect(payload).toBeUndefined();
  } else {
    expect(result.ok).toBe(true);
    expect(payload?.thumbnail_url).toMatch(/^https:\/\//);
  }
});
test("a non-pending submission is never newly sent for review", async () => {
  row.status = "REJECTED";
  expect((await sendSubmissionToAri("s1")).ok).toBe(false);
  expect(payload).toBeUndefined();
});
test("reviewers receive the journaled lapse links without them touching the time math", async () => {
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  const meta = payload?.meta as Record<string, unknown>;
  expect(meta.lapse_links).toEqual(["https://lapse.test/watch/lapse-a"]);
  // Lapse links are informational: hours still come from the accounted source.
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBe(2);
});
test("a submission with no lapse attachments sends no lapse_links key", async () => {
  row.project.journalEntries = [];
  await sendSubmissionToAri("s1");
  expect(payload?.meta).not.toHaveProperty("lapse_links");
});
test("lapse links are deduped and fall back to the public timelapse URL", () => {
  const links = lapseLinksFromJournals([
    { lapseEvidence: [{ id: "a", playbackUrl: "https://lapse.test/watch/a" }] },
    { lapseEvidence: [{ id: "a", playbackUrl: "https://lapse.test/watch/a" }] },
    { lapseEvidence: [{ id: "b", playbackUrl: null }] },
    { lapseEvidence: [{ id: "" }, null, "junk", 7] },
  ]);
  expect(links).toEqual([
    "https://lapse.test/watch/a",
    "https://lapse.hackclub.com/timelapse/b",
  ]);
});
