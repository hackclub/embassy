import { beforeEach, expect, mock, test } from "bun:test";

let payload: Record<string, unknown> | undefined;
let afterSend: (() => void) | undefined;
let afterStatus: (() => void) | undefined;
let withdrawError: { code: string } | null = null;
let withdrawn: string[] = [];
let statusQueue: Array<{ phase: string } | { code: string } | { error: true }> = [];
class AriApiError extends Error { code?: string }
const row = {
  id: "s1", userId: "maker", title: "Fixture", description: "Fixture", noteForReviewer: null,
  hackatimeHours: 2, status: "SUBMITTED", creditsAwarded: null as number | null,
  hackatimeSourceUid: "original-uid", hackatimeSourceProjects: ["original-project"], hackatimeSourceStartDate: "2026-09-01",
  ariSubmissionId: null as string | null, ariPhase: null as string | null, ariDecision: null as string | null, ariSendError: null as string | null,
  user: { email: "maker@example.test", name: "Maker", slackId: "U_TEST", hackatimeUid: "new-uid" },
  project: { title: "Renamed", description: "Changed", githubUrl: "https://example.test/code", demoUrl: "https://example.test/demo", thumbnailUrl: "https://example.test/image" as string | null, hackatimeProjects: ["renamed-project"], aiDeclaration: null,
    journalEntries: [] as Array<Record<string, unknown>>,
    unclaimedSeconds: 0 as number,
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
  AriApiError,
  Ari: class { ships = {
    create: async (input: Record<string, unknown>) => { payload = input; afterSend?.(); return { id: "ari-1", status: "accepted" as const }; },
    withdraw: async (externalId: string) => {
      if (withdrawError) { const err = new AriApiError("withdraw refused"); err.code = withdrawError.code; throw err; }
      withdrawn.push(externalId);
      return { status: "withdrawn" as const, id: "ari-old" };
    },
    status: async () => {
      afterStatus?.();
      const next = statusQueue.shift();
      if (next && "error" in next) throw new Error("status unreachable");
      if (next && "code" in next) { const err = new AriApiError("gone"); err.code = next.code; throw err; }
      const phase = next && "phase" in next ? next.phase : "processing";
      return { id: "ari-1", external_id: "s1", version: 1, phase: phase as "processing", decision: null };
    },
  }; },
}));
process.env.FEATURE_ARI = "true";
process.env.ARI_PROGRAM_ID = "isolated";
process.env.ARI_SIGNING_SECRET = "isolated";
process.env.ARI_WEBHOOK_SECRET = "isolated";
const { sendSubmissionToAri } = await import("./ari");
beforeEach(() => {
  row.status = "SUBMITTED"; row.ariSubmissionId = null; row.ariPhase = null; row.ariDecision = null;
  row.creditsAwarded = null; row.hackatimeSourceProjects = ["original-project"];
  row.ariSendError = null; row.hackatimeHours = 2;
  row.project.journalEntries = [];
  row.project.unclaimedSeconds = 0;
  payload = undefined; afterSend = undefined; afterStatus = undefined; statusQueue = [];
  withdrawn = []; withdrawError = null;
});
test("Ari receives every linked Hackatime source, not the edited project link", async () => {
  row.hackatimeSourceProjects = ["original-project", "second-source"];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(payload?.hackatime_projects).toEqual(["original-project", "second-source"]);
  expect((payload?.maker as Record<string, unknown>)?.hackatime_id).toBe("original-uid");
});
test("the stored phase comes from Ari's own status, not a hardcoded guess", async () => {
  await sendSubmissionToAri("s1");
  expect(row.ariPhase).toBe("processing");
});
test("a webhook phase that lands during the create→status window is preserved", async () => {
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
test("reviewers receive the program hours Hackatime reported", async () => {
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  const meta = payload?.meta as Record<string, unknown>;
  expect(meta).not.toHaveProperty("lapse_links");
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBe(2);
});
test("a fully journaled ship sends its journals as evidence with zero minutes", async () => {
  row.project.journalEntries = [
    { id: "j1", userId: "maker", projectId: "", title: "Built it", content: "Built the whole thing.", entryDate: new Date("2026-09-10T00:00:00Z"), capturedSeconds: 7200 },
  ];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  const journals = payload?.journals as Array<{ minutes: number }>;
  expect(journals).toHaveLength(1);
  expect(journals[0]?.minutes).toBe(0);
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBe(2);
});
test("a partially journaled ship still sends the full tracked total once", async () => {
  row.project.journalEntries = [
    { id: "j1", userId: "maker", projectId: "", title: "Built half", content: "Built half of it.", entryDate: new Date("2026-09-10T00:00:00Z"), capturedSeconds: 3600 },
  ];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect((payload?.journals as Array<{ minutes: number }>)[0]?.minutes).toBe(0);
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBe(2);
});
test("a fractional-hour total survives the minutes round-trip", async () => {
  row.hackatimeHours = 7.21;
  row.project.journalEntries = [
    { id: "j1", userId: "maker", projectId: "", title: "Big push", content: "Most of the work.", entryDate: new Date("2026-09-10T00:00:00Z"), capturedSeconds: 25200 },
    { id: "j2", userId: "maker", projectId: "", title: "Polish", content: "Small fixes.", entryDate: new Date("2026-09-11T00:00:00Z"), capturedSeconds: 740 },
  ];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBe(7.22);
});
test("a legacy submission whose hours exceed its journals is reconciled from the bucket", async () => {
  row.project.unclaimedSeconds = 1800;
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  const journals = payload?.journals as Array<{ minutes: number }>;
  const journalMinutes = (row.project.journalEntries as Array<{ capturedSeconds?: number }>)
    .reduce((s, e) => s + Math.round((e.capturedSeconds ?? 0) / 60), 0);
  expect(journals.reduce((s, j) => s + j.minutes, 0)).toBe(
    Math.round(1800 / 60) + journalMinutes,
  );
});
test("unclaimed time is sent as its own journal, with program_hours covering the rest", async () => {
  row.project.journalEntries = [
    { id: "j1", userId: "maker", projectId: "", title: "Built it", content: "Built the whole thing.", entryDate: new Date("2026-09-10T00:00:00Z"), capturedSeconds: 7200 },
  ];
  row.project.unclaimedSeconds = 1800;
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  const journals = payload?.journals as Array<{ minutes: number; text: string }>;
  expect(journals).toHaveLength(2);
  expect(journals[0]?.minutes).toBe(0);
  expect(journals[1]?.minutes).toBe(30);
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBe(1.5);
});
test("a ship withdrawn in Ari is sent fresh, not as a correction", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "withdrawn" }];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("is_update");
  expect(row.ariSubmissionId).toBe("ari-1");
  expect(row.ariPhase).toBe("processing");
});
test("a ship reverted in Ari is sent fresh, not as a correction", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "reverted" }];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("is_update");
  expect(row.ariSubmissionId).toBe("ari-1");
});
test("a ship missing in Ari is treated as withdrawn", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ code: "not_found" }];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("is_update");
  expect(row.ariSubmissionId).toBe("ari-1");
});
test("an unreachable status check never blocks the send", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "under_review";
  statusQueue = [{ error: true }];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(payload?.is_update).toBe(true);
  expect(withdrawn).toEqual(["s1"]);
});
test("a stored withdrawn phase is arbitrated by the live check, not refused", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "withdrawn";
  statusQueue = [{ phase: "under_review" }];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(payload?.is_update).toBe(true);
});
test("an update releases Ari's open ship first, because Ari never edits a ship in place", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "under_review" }];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(withdrawn).toEqual(["s1"]);
  expect(row.ariSubmissionId).toBe("ari-1");
});
test("a ship already gone in Ari is sent fresh without a pointless withdraw", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "withdrawn" }];
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(withdrawn).toEqual([]);
});
test("an update Ari refuses to release is reported instead of silently dropped", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "under_review" }];
  withdrawError = { code: "internal_error" };
  const result = await sendSubmissionToAri("s1");
  expect(result.ok).toBe(false);
  expect(payload).toBeUndefined();
  expect(row.ariSubmissionId).toBe("ari-old");
  expect(row.ariSendError).toContain("earlier version");
});
test("a withdraw that finds nothing queued is not treated as a failure", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "under_review" }];
  withdrawError = { code: "not_queued" };
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect(payload).toBeDefined();
});
test("Ari's 50 project ceiling is honoured and the shortfall is disclosed", async () => {
  row.hackatimeSourceProjects = Array.from({ length: 57 }, (_, i) => `source-${i}`);
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect((payload?.hackatime_projects as string[]).length).toBe(50);
  expect((payload?.meta as Record<string, unknown>).hackatime_projects_omitted).toContain("7 linked");
});
test("a project list inside Ari's ceiling discloses nothing", async () => {
  expect((await sendSubmissionToAri("s1")).ok).toBe(true);
  expect((payload?.meta as Record<string, unknown>)).not.toHaveProperty("hackatime_projects_omitted");
});
test("a withdrawn live phase never clears an awarded row", async () => {
  row.status = "ACCEPTED"; row.creditsAwarded = 20;
  row.ariSubmissionId = "ari-old"; row.ariPhase = "reviewed"; row.ariDecision = "approved";
  statusQueue = [{ phase: "withdrawn" }];
  expect((await sendSubmissionToAri("s1")).ok).toBe(false);
  expect(payload).toBeUndefined();
  expect(row.ariSubmissionId).toBe("ari-old");
});
