import { beforeEach, expect, mock, test } from "bun:test";

type Call = { target: "ari" | "thesis"; method: string; arg: unknown };
let calls: Call[] = [];
let thesisCreateError: { code?: string; message: string } | null = null;
let thesisWithdrawError: { code: string } | null = null;
let ariWithdrawError: { code: string } | null = null;
let ariPhase = "processing";
let userBanned = false;
let sweepWhere: Record<string, unknown> | undefined;

class AriApiError extends Error {
  code?: string;
  status = 500;
  field?: string;
}
function apiError(code: string, message = code): AriApiError {
  const error = new AriApiError(message);
  error.code = code;
  return error;
}

const row: Record<string, unknown> = {
  id: "s1", userId: "maker", title: "Fixture", description: "Fixture", noteForReviewer: null,
  status: "SUBMITTED", creditsAwarded: null, hackatimeWaived: false,
  hackatimeSourceUid: "uid", hackatimeSourceProjects: ["proj"], hackatimeSourceStartDate: "2026-09-01",
  journalHours: null, journalUrl: null, journalMarkdown: null, journalFetchedAt: null,
  ariSubmissionId: null, ariPhase: null, ariDecision: null, ariSendError: null,
  thesisSentAt: null, thesisError: null, thesisRemovedAt: null,
  teamLeadSubmissionId: null, projectId: "p1", createdAt: new Date("2026-11-01T00:00:00Z"),
  user: { email: "maker@example.test", displayName: "Maker", slackId: "U1", hackatimeUid: "uid" },
  project: {
    title: "Fixture", description: "d", githubUrl: "https://example.test/code",
    demoUrl: "https://example.test/demo", journalUrl: null, hackatimeProjects: ["proj"],
    thumbnailUrl: "https://example.test/image", track: "software", aiDeclaration: null,
    flaggedAt: null, flaggedReason: null, _count: { members: 1 }, journalEntries: [],
  },
};

type Args = { where?: Record<string, unknown>; data?: Record<string, unknown> };
mock.module("@/lib/prisma", () => ({
  prisma: {
    submission: {
      findMany: async ({ where }: Args) => { sweepWhere = where; return []; },
      count: async () => 0,
      findUnique: async () => structuredClone(row),
      update: async ({ data }: Args) => Object.assign(row, data),
      updateMany: async ({ data }: Args) => { Object.assign(row, data); return { count: 1 }; },
    },
    user: { count: async () => (userBanned ? 1 : 0) },
  },
}));
mock.module("@hackclub/ari", () => ({
  AriApiError,
  Ari: class {
    target: "ari" | "thesis";
    constructor(input: { baseUrl?: string }) { this.target = input.baseUrl ? "thesis" : "ari"; }
    ships = {
      create: async (arg: unknown) => {
        calls.push({ target: this.target, method: "create", arg });
        if (this.target === "thesis" && thesisCreateError) {
          throw apiError(thesisCreateError.code ?? "boom", thesisCreateError.message);
        }
        return { id: `${this.target}-1`, status: "accepted" as const };
      },
      withdraw: async (arg: unknown) => {
        calls.push({ target: this.target, method: "withdraw", arg });
        const failure = this.target === "thesis" ? thesisWithdrawError : ariWithdrawError;
        if (failure) throw apiError(failure.code);
        return { status: "withdrawn" as const, id: "x" };
      },
      status: async () => ({ id: "ari-1", external_id: "s1", version: 1, phase: ariPhase, decision: null }),
    };
  },
}));

function configure(thesisOn: boolean) {
  process.env.FEATURE_ARI = "true";
  process.env.ARI_PROGRAM_ID = "ari-program";
  process.env.ARI_SIGNING_SECRET = "ari-secret";
  process.env.ARI_WEBHOOK_SECRET = "ari-webhook";
  process.env.FEATURE_THESIS = thesisOn ? "true" : "false";
  process.env.THESIS_URL = "http://localhost:4000";
  process.env.THESIS_PROGRAM_ID = "thesis-program";
  process.env.THESIS_SIGNING_SECRET = "thesis-secret";
}

configure(true);
const { sendSubmissionToAri, withdrawSubmissionFromAri } = await import("./ari");
const { syncThesisForPhase, removeSettledFromThesis } = await import("./thesis-sync");

const sentTo = (target: "ari" | "thesis", method: string) =>
  calls.filter((call) => call.target === target && call.method === method);

beforeEach(() => {
  calls = []; thesisCreateError = null; thesisWithdrawError = null; ariWithdrawError = null;
  ariPhase = "processing";
  userBanned = false;
  (row.project as Record<string, unknown>).flaggedAt = null;
  Object.assign(row, {
    creditsAwarded: null,
    status: "SUBMITTED", ariSubmissionId: null, ariPhase: null, ariSendError: null,
    thesisSentAt: null, thesisError: null, thesisRemovedAt: null,
  });
  configure(true);
});

test("a send goes to ari and thesis with the identical payload", async () => {
  const result = await sendSubmissionToAri("s1");
  expect(result.ok).toBe(true);
  const [ariCall] = sentTo("ari", "create");
  const [thesisCall] = sentTo("thesis", "create");
  expect(thesisCall!.arg).toEqual(ariCall!.arg);
  expect(row.thesisSentAt).toBeInstanceOf(Date);
  expect(row.thesisError).toBeNull();
});

test("a thesis failure leaves the ari result untouched and is recorded", async () => {
  thesisCreateError = { code: "invalid_payload", message: "nope" };
  const result = await sendSubmissionToAri("s1");
  expect(result).toMatchObject({ ok: true, ariId: "ari-1" });
  expect(row.ariSubmissionId).toBe("ari-1");
  expect(row.ariSendError).toBeNull();
  expect(row.thesisSentAt).toBeNull();
  expect(row.thesisError).toContain("invalid_payload");
});

test("with the feature off nothing goes to thesis", async () => {
  configure(false);
  const result = await sendSubmissionToAri("s1");
  expect(result.ok).toBe(true);
  expect(sentTo("thesis", "create")).toHaveLength(0);
  await withdrawSubmissionFromAri("s1");
  expect(sentTo("thesis", "withdraw")).toHaveLength(0);
  expect(await syncThesisForPhase({ id: "s1", thesisSentAt: new Date(), thesisError: null, thesisRemovedAt: null }, "fraud_review")).toBeNull();
});

test("withdrawing from ari withdraws from thesis, once", async () => {
  row.thesisSentAt = new Date();
  await withdrawSubmissionFromAri("s1");
  expect(sentTo("ari", "withdraw")).toHaveLength(1);
  expect(sentTo("thesis", "withdraw")).toHaveLength(1);
  expect(row.thesisRemovedAt).toBeInstanceOf(Date);
  await withdrawSubmissionFromAri("s1");
  expect(sentTo("thesis", "withdraw")).toHaveLength(1);
});

test("thesis is still withdrawn when ari refuses, and thesis errors never throw", async () => {
  row.thesisSentAt = new Date();
  ariWithdrawError = { code: "server_error" };
  thesisWithdrawError = { code: "server_error" };
  await expect(withdrawSubmissionFromAri("s1")).rejects.toThrow();
  expect(sentTo("thesis", "withdraw")).toHaveLength(1);
  expect(row.thesisRemovedAt).toBeNull();
  expect(row.thesisError).toContain("server_error");
});

test("not_queued from thesis counts as removed", async () => {
  row.thesisSentAt = new Date();
  thesisWithdrawError = { code: "not_queued" };
  await withdrawSubmissionFromAri("s1");
  expect(row.thesisRemovedAt).toBeInstanceOf(Date);
});

test("the hourly sync removes ships that reached fraud review, second pass or approval", async () => {
  for (const phase of ["fraud_review", "second_pass", "approved"]) {
    calls = [];
    Object.assign(row, { thesisSentAt: new Date(), thesisRemovedAt: null });
    const outcome = await syncThesisForPhase(
      { id: "s1", thesisSentAt: new Date(), thesisError: null, thesisRemovedAt: null },
      phase,
    );
    expect(outcome).toBe("removed");
    expect(sentTo("thesis", "withdraw")).toHaveLength(1);
  }
});

test("the hourly sync keeps ships still in review and retries failed sends", async () => {
  expect(await syncThesisForPhase(
    { id: "s1", thesisSentAt: new Date(), thesisError: null, thesisRemovedAt: null }, "review",
  )).toBeNull();
  expect(calls).toHaveLength(0);
  Object.assign(row, { ariSubmissionId: "ari-1", thesisError: "Thesis rejected this ship" });
  const outcome = await syncThesisForPhase(
    { id: "s1", thesisSentAt: null, thesisError: "Thesis rejected this ship", thesisRemovedAt: null }, "review",
  );
  expect(outcome).toBe("retried");
  expect(sentTo("ari", "create")).toHaveLength(0);
  expect(sentTo("thesis", "create")).toHaveLength(1);
  expect(row.thesisSentAt).toBeInstanceOf(Date);
});

test("removeSettledFromThesis tolerates an empty queue", async () => {
  expect(await removeSettledFromThesis(10)).toBe(0);
});

test("a retry never sends a flagged, banned or settled ship back to thesis", async () => {
  const failed = { id: "s1", thesisSentAt: null, thesisError: "Thesis rejected this ship", thesisRemovedAt: null };
  Object.assign(row, { ariSubmissionId: "ari-1", thesisError: failed.thesisError });
  (row.project as Record<string, unknown>).flaggedAt = new Date();
  expect(await syncThesisForPhase(failed, "review")).toBeNull();
  (row.project as Record<string, unknown>).flaggedAt = null;
  userBanned = true;
  expect(await syncThesisForPhase(failed, "review")).toBeNull();
  userBanned = false;
  row.status = "ACCEPTED";
  expect(await syncThesisForPhase(failed, "review")).toBeNull();
  expect(sentTo("thesis", "create")).toHaveLength(0);
});

test("a send that failed is still withdrawn, since it may have reached thesis", async () => {
  row.thesisError = "Couldn't reach Thesis.";
  thesisWithdrawError = { code: "not_found" };
  await withdrawSubmissionFromAri("s1");
  expect(sentTo("thesis", "withdraw")).toHaveLength(1);
  expect(row.thesisRemovedAt).toBeInstanceOf(Date);
});

test("a ship never attempted is not withdrawn from thesis", async () => {
  await withdrawSubmissionFromAri("s1");
  expect(sentTo("thesis", "withdraw")).toHaveLength(0);
});

test("the sweep also covers rejected, withdrawn, flagged and banned ships and failed sends", async () => {
  await removeSettledFromThesis(10);
  const text = JSON.stringify(sweepWhere);
  for (const part of ["REJECTED", "withdrawn", "flaggedAt", "bannedAt", "thesisError"]) {
    expect(text).toContain(part);
  }
});
