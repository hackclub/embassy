import { beforeEach, expect, mock, test } from "bun:test";

let payload: Record<string, unknown> | undefined;
let afterSend: (() => void) | undefined;
let afterStatus: (() => void) | undefined;
let withdrawError: { code: string } | null = null;
let withdrawn: string[] = [];
let statusQueue: Array<{ phase: string } | { code: string } | { error: true }> = [];
let teammateRows: Array<Record<string, unknown>> = [];
class AriApiError extends Error { code?: string }
const journalSnapshot = {
  journalHours: 6.5,
  journalUrl: "https://github.com/you/lamp/blob/main/journal.md",
  journalMarkdown: "Day 1: soldered the charger, 2h.",
  journalFetchedAt: new Date("2026-11-09T12:00:00Z"),
};
const row = {
  id: "s1", userId: "maker", title: "Fixture", description: "Fixture", noteForReviewer: null,
  hackatimeHours: 2, status: "SUBMITTED", createdAt: new Date("2026-09-20T00:00:00Z"),
  journalHours: null as number | null, journalUrl: null as string | null, journalMarkdown: null as string | null, journalFetchedAt: null as Date | null, creditsAwarded: null as number | null,
  hackatimeSourceUid: "original-uid", hackatimeSourceProjects: ["original-project"], hackatimeSourceStartDate: "2026-09-01",
  ariSubmissionId: null as string | null, ariPhase: null as string | null, ariDecision: null as string | null, ariSendError: null as string | null,
  user: { email: "maker@example.test", name: "Maker", slackId: "U_TEST", hackatimeUid: "new-uid" },
  project: { title: "Renamed", description: "Changed", githubUrl: "https://example.test/code", demoUrl: "https://example.test/demo", journalUrl: "https://github.com/you/lamp/blob/main/journal.md" as string | null, thumbnailUrl: "https://example.test/image" as string | null, hackatimeProjects: ["renamed-project"], aiDeclaration: null,
    journalEntries: [] as Array<Record<string, unknown>>,
    unclaimedSeconds: 0 as number,
  },
};
type Input = { where: { id: string; ariSubmissionId?: null; status?: string }; data: Partial<typeof row> };
const db = {
  submission: {
    findMany: async ({ where }: { where: { teamLeadSubmissionId?: string } }) =>
      where.teamLeadSubmissionId ? structuredClone(teammateRows) : [{ ...structuredClone(row), projectId: "", reshipBaselineHours: null, countedShipIds: [] }],
    findUnique: async () => structuredClone(row),
    update: async ({ data }: Input) => Object.assign(row, data),
    updateMany: async ({ where, data }: Input) => {
      if ((where.status && where.status !== row.status) || (where.ariSubmissionId === null && row.ariSubmissionId !== null)) return { count: 0 };
      Object.assign(row, data); return { count: 1 };
    },
  },
};
mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/repoConflict", () => ({
	findRepoConflictMessage: async () => null
}));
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
const { sendSubmissionToReview } = await import("./review");
beforeEach(() => {
  row.status = "SUBMITTED"; row.ariSubmissionId = null; row.ariPhase = null; row.ariDecision = null;
  row.creditsAwarded = null; row.hackatimeSourceProjects = ["original-project"];
  row.ariSendError = null; row.hackatimeHours = 2;
  row.project.journalEntries = [];
  row.project.unclaimedSeconds = 0;
  Object.assign(row.project, { track: "software", demoUrl: "https://example.test/demo", journalUrl: "https://github.com/you/lamp/blob/main/journal.md" });
  payload = undefined; afterSend = undefined; afterStatus = undefined; statusQueue = [];
  withdrawn = []; withdrawError = null;
  teammateRows = [];
  Object.assign(row, { hackatimeWaived: false, hackatimeSourceUid: "original-uid", hackatimeSourceStartDate: "2026-09-01", journalHours: null, journalUrl: null, journalMarkdown: null, journalFetchedAt: null });
  Object.assign(row.project, { track: "software" });
});
test("a team ship lists every teammate as a collaborator with their own hackatime", async () => {
  teammateRows = [{
    hackatimeSourceUid: "ht-mate",
    hackatimeSourceProjects: ["mate-project"],
    user: { email: "mate@example.test", displayName: "Mate", name: null, slackId: "U_MATE" },
  }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload?.collaborators).toEqual([
    {
      email: "maker@example.test",
      name: "maker@example.test",
      slack_id: "U_TEST",
      hackatime_id: "original-uid",
      hackatime_projects: ["original-project"]
    },
    {
      email: "mate@example.test",
      name: "Mate",
      slack_id: "U_MATE",
      hackatime_id: "ht-mate",
      hackatime_projects: ["mate-project"],
    }
  ]);
  expect(payload?.hackatime_projects).toEqual(["original-project"]);
});
test("every journal on a team ship names a collaborator, and a teammate row with the owner's email is not repeated", async () => {
  Object.assign(row, journalSnapshot);
  teammateRows = [
    { hackatimeSourceUid: null, hackatimeSourceProjects: [], user: { email: "Maker@Example.test", displayName: "Maker", name: null, slackId: "U_TEST" } },
    { hackatimeSourceUid: null, hackatimeSourceProjects: [], user: { email: "mate@example.test", displayName: "Mate", name: null, slackId: "U_MATE" } },
  ];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  const emails = (payload?.collaborators as Array<{ email: string }>).map((collaborator) => collaborator.email.toLowerCase());
  expect(emails).toEqual(["maker@example.test", "mate@example.test"]);
  const journals = payload?.journals as Array<{ email: string }>;
  expect(journals.length).toBeGreaterThan(0);
  for (const journal of journals) expect(emails).toContain(journal.email.toLowerCase());
});
test("a solo ship has no collaborators and keeps journal program time on the maker", async () => {
  Object.assign(row, { ...journalSnapshot, hackatimeWaived: true, hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null });
  Object.assign(row.project, { track: "hardware" });
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("collaborators");
  expect((payload?.maker as Record<string, unknown>)?.program_minutes).toBe(390);
});
test("a teammate with no email stops the team ship instead of dropping them", async () => {
  teammateRows = [{
    hackatimeSourceUid: null,
    hackatimeSourceProjects: [],
    user: { email: null, displayName: "Mate", name: null, slackId: "U_MATE" },
  }];
  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(false);
  expect(payload).toBeUndefined();
});
test("hardware shipped without hackatime goes to Ari with its journal hours as the time source", async () => {
  Object.assign(row, { ...journalSnapshot, hackatimeWaived: true, hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null });
  Object.assign(row.project, { track: "hardware" });
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload?.track).toBe("hardware");
  expect(payload).not.toHaveProperty("hackatime_projects");
  expect(payload?.maker).not.toHaveProperty("hackatime_id");
  expect((payload?.meta as Record<string, unknown>)?.hours_note).toBeDefined();
  expect((payload?.maker as Record<string, unknown>)?.program_minutes).toBe(390);
  const journals = payload?.journals as Array<Record<string, unknown>>;
  expect(journals).toHaveLength(1);
  expect(journals[0]?.minutes).toBe(0);
  expect(journals[0]?.email).toBe("maker@example.test");
  expect(journals[0]?.markdown).toBe("Day 1: soldered the charger, 2h.");
  expect(journals[0]?.text).toContain("Maker reported 6.5h of build time on Embassy");
  expect(payload?.evidence).toContain("devlog");
});
test("journal hours over a day still fit, because they go as program time", async () => {
  Object.assign(row, { ...journalSnapshot, journalHours: 40, hackatimeWaived: true, hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null });
  Object.assign(row.project, { track: "hardware" });
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect((payload?.maker as Record<string, unknown>)?.program_minutes).toBe(2400);
  for (const journal of payload?.journals as Array<Record<string, unknown>>) {
    expect(journal.minutes as number).toBeLessThanOrEqual(1440);
  }
});
test("a waived hardware ship with a journal but no hours is refused", async () => {
  Object.assign(row, { hackatimeWaived: true, hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null, journalHours: null });
  Object.assign(row.project, { track: "hardware" });
  expect((await sendSubmissionToReview("s1")).ok).toBe(false);
  expect(payload).toBeUndefined();
});
test("hardware ships with a journal and no demo url", async () => {
  Object.assign(row.project, { track: "hardware", demoUrl: null });
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("demo_url");
  expect((payload?.meta as Record<string, unknown>)?.journal_url).toBe("https://github.com/you/lamp/blob/main/journal.md");
});
test("hardware shipped without hackatime or a journal is refused", async () => {
  Object.assign(row, { journalHours: null, journalMarkdown: null, hackatimeWaived: true, hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null });
  Object.assign(row.project, { track: "hardware", journalUrl: null });
  expect((await sendSubmissionToReview("s1")).ok).toBe(false);
  expect(payload).toBeUndefined();
});
test("hardware already in the queue with hackatime still ships without a journal", async () => {
  Object.assign(row.project, { track: "hardware", journalUrl: null });
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
});
test("software without a demo url is refused", async () => {
  Object.assign(row.project, { demoUrl: null });
  expect((await sendSubmissionToReview("s1")).ok).toBe(false);
});
test("a hardware team with no hackatime ships its journal hours on the maker, not a placeholder", async () => {
  Object.assign(row, { ...journalSnapshot, hackatimeWaived: true, hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null });
  Object.assign(row.project, { track: "hardware" });
  teammateRows = [{
    hackatimeSourceUid: null,
    hackatimeSourceProjects: [],
    user: { email: "mate@example.test", displayName: "Mate", name: null, slackId: "U_MATE" },
  }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  const collaborators = payload?.collaborators as Array<Record<string, unknown>>;
  expect(collaborators[0]?.email).toBe("maker@example.test");
  expect(collaborators[0]?.program_minutes).toBe(390);
  expect(collaborators[1]).not.toHaveProperty("program_minutes");
  expect(payload?.maker).not.toHaveProperty("program_minutes");
  expect((payload?.journals as Array<Record<string, unknown>>)[0]?.minutes).toBe(0);
});
test("a ship with hackatime projects gets no placeholder program time", async () => {
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload?.maker).not.toHaveProperty("program_minutes");
});
test("an unverified legacy row without the hardware waiver is still refused", async () => {
  Object.assign(row, { hackatimeSourceUid: null });
  expect((await sendSubmissionToReview("s1")).ok).toBe(false);
  expect(payload).toBeUndefined();
});
test("Ari receives every linked Hackatime source, not the edited project link", async () => {
  row.hackatimeSourceProjects = ["original-project", "second-source"];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload?.hackatime_projects).toEqual(["original-project", "second-source"]);
  expect((payload?.maker as Record<string, unknown>)?.hackatime_id).toBe("original-uid");
});
test("the stored phase comes from Ari's own status, not a hardcoded guess", async () => {
  await sendSubmissionToReview("s1");
  expect(row.ariPhase).toBe("processing");
});
test("a webhook phase that lands during the create→status window is preserved", async () => {
  afterStatus = () => { row.ariSubmissionId = "ari-1"; row.ariPhase = "reviewed"; row.ariDecision = "approved"; };
  await sendSubmissionToReview("s1");
  expect(row.ariPhase).toBe("reviewed");
  expect(row.ariDecision).toBe("approved");
});
test("a late create response cannot overwrite the webhook's reviewed phase", async () => {
  afterSend = () => { row.status = "ACCEPTED"; row.ariSubmissionId = "ari-1"; row.ariPhase = "reviewed"; row.ariDecision = "approved"; };
  await sendSubmissionToReview("s1");
  expect(row.ariPhase).toBe("reviewed");
  expect(row.ariDecision).toBe("approved");
});
test("dev allows a missing thumbnail and falls back to a placeholder URL", async () => {
  row.project.thumbnailUrl = null;
  const result = await sendSubmissionToReview("s1");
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
  expect((await sendSubmissionToReview("s1")).ok).toBe(false);
  expect(payload).toBeUndefined();
});
test("reviewers receive no program_hours because Hackatime time is not program-added time", async () => {
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  const meta = payload?.meta as Record<string, unknown>;
  expect(meta).not.toHaveProperty("lapse_links");
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBeUndefined();
});
test("a fully journaled ship sends its journals as evidence with zero minutes", async () => {
  row.project.journalEntries = [
    { id: "j1", userId: "maker", projectId: "", title: "Built it", content: "Built the whole thing.", entryDate: new Date("2026-09-10T00:00:00Z"), createdAt: new Date("2026-09-10T00:00:00Z"), lapses: [], capturedSeconds: 7200 },
  ];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  const journals = payload?.journals as Array<{ minutes: number; email: string }>;
  expect(journals).toHaveLength(1);
  expect(journals[0]?.minutes).toBe(0);
  expect(journals.every((journal) => journal.email === "maker@example.test")).toBe(true);
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBeUndefined();
});
test("a partially journaled ship still sends the full tracked total once", async () => {
  row.project.journalEntries = [
    { id: "j1", userId: "maker", projectId: "", title: "Built half", content: "Built half of it.", entryDate: new Date("2026-09-10T00:00:00Z"), createdAt: new Date("2026-09-10T00:00:00Z"), lapses: [], capturedSeconds: 3600 },
  ];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect((payload?.journals as Array<{ minutes: number }>)[0]?.minutes).toBe(0);
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBeUndefined();
});
test("a fractional-hour total is sent as reported", async () => {
  row.hackatimeHours = 7.21;
  row.project.journalEntries = [
    { id: "j1", userId: "maker", projectId: "", title: "Big push", content: "Most of the work.", entryDate: new Date("2026-09-10T00:00:00Z"), createdAt: new Date("2026-09-10T00:00:00Z"), lapses: [], capturedSeconds: 25200 },
    { id: "j2", userId: "maker", projectId: "", title: "Polish", content: "Small fixes.", entryDate: new Date("2026-09-11T00:00:00Z"), createdAt: new Date("2026-09-11T00:00:00Z"), lapses: [], capturedSeconds: 740 },
  ];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBeUndefined();
});
test("unclaimed tracked time never becomes a journal entry", async () => {
  row.project.unclaimedSeconds = 1800;
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("journals");
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBeUndefined();
});
test("journals stay at zero minutes even when unclaimed tracked time exists", async () => {
  row.project.journalEntries = [
    { id: "j1", userId: "maker", projectId: "", title: "Built it", content: "Built the whole thing.", entryDate: new Date("2026-09-10T00:00:00Z"), createdAt: new Date("2026-09-10T00:00:00Z"), lapses: [], capturedSeconds: 7200 },
  ];
  row.project.unclaimedSeconds = 1800;
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  const journals = payload?.journals as Array<{ minutes: number }>;
  expect(journals).toHaveLength(1);
  expect(journals[0]?.minutes).toBe(0);
  expect((payload?.maker as Record<string, unknown>)?.program_hours).toBeUndefined();
});
test("a ship withdrawn in Ari is sent fresh, not as a correction", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "withdrawn" }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("is_update");
  expect(row.ariSubmissionId).toBe("ari-1");
  expect(row.ariPhase).toBe("processing");
});
test("a ship reverted in Ari is sent fresh, not as a correction", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "reverted" }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("is_update");
  expect(row.ariSubmissionId).toBe("ari-1");
});
test("a ship missing in Ari is treated as withdrawn", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ code: "not_found" }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload).not.toHaveProperty("is_update");
  expect(row.ariSubmissionId).toBe("ari-1");
});
test("an unreachable status check never blocks the send", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "under_review";
  statusQueue = [{ error: true }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload?.is_update).toBe(true);
  expect(withdrawn).toEqual(["s1"]);
});
test("a stored withdrawn phase is arbitrated by the live check, not refused", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "withdrawn";
  statusQueue = [{ phase: "under_review" }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload?.is_update).toBe(true);
});
test("an update releases Ari's open ship first, because Ari never edits a ship in place", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "under_review" }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(withdrawn).toEqual(["s1"]);
  expect(row.ariSubmissionId).toBe("ari-1");
});
test("a ship already gone in Ari is sent fresh without a pointless withdraw", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "withdrawn" }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(withdrawn).toEqual([]);
});
test("an update Ari refuses to release is reported instead of silently dropped", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "under_review" }];
  withdrawError = { code: "internal_error" };
  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(false);
  expect(payload).toBeUndefined();
  expect(row.ariSubmissionId).toBe("ari-old");
  expect(row.ariSendError).toContain("earlier version");
});
test("a withdraw that finds nothing queued is not treated as a failure", async () => {
  row.ariSubmissionId = "ari-old"; row.ariPhase = "review";
  statusQueue = [{ phase: "under_review" }];
  withdrawError = { code: "not_queued" };
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(payload).toBeDefined();
});
test("Ari's 50 project ceiling is honoured and the shortfall is disclosed", async () => {
  row.hackatimeSourceProjects = Array.from({ length: 57 }, (_, i) => `source-${i}`);
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect((payload?.hackatime_projects as string[]).length).toBe(50);
  expect((payload?.meta as Record<string, unknown>).hackatime_projects_omitted).toContain("7 linked");
});
test("a project list inside Ari's ceiling discloses nothing", async () => {
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect((payload?.meta as Record<string, unknown>)).not.toHaveProperty("hackatime_projects_omitted");
});
test("a withdrawn live phase never clears an awarded row", async () => {
  row.status = "ACCEPTED"; row.creditsAwarded = 20;
  row.ariSubmissionId = "ari-old"; row.ariPhase = "reviewed"; row.ariDecision = "approved";
  statusQueue = [{ phase: "withdrawn" }];
  expect((await sendSubmissionToReview("s1")).ok).toBe(false);
  expect(payload).toBeUndefined();
  expect(row.ariSubmissionId).toBe("ari-old");
});
