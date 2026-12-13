import { beforeEach, expect, mock, test } from "bun:test";

type Candidate = {
  id: string;
  creditsAwarded: number | null;
  teamLeadSubmissionId: string | null;
  project: { flaggedAt: Date | null } | null;
};

let candidates: Candidate[] = [];
let queried: Record<string, unknown> | null = null;
let liveStatus: { phase: string } | Error = { phase: "review" };
let sendResult: Record<string, unknown> = { ok: true, ariId: "TH-1" };
let thesisOn = true;
let ariOn = true;
const calls: string[] = [];

class AriApiError extends Error {
  code?: string;
}

mock.module("@hackclub/ari", () => ({ AriApiError }));
mock.module("@/lib/prisma", () => ({
  prisma: {
    submission: {
      findMany: async (args: Record<string, unknown>) => {
        queried = args;
        return candidates;
      },
    },
  },
}));
mock.module("@/lib/thesis", () => ({ isThesisEnabled: () => thesisOn }));
mock.module("@/lib/ari-client", () => ({
  isAriEnabled: () => ariOn,
  getAriClient: () => ({
    ships: {
      status: async ({ external_id: id }: { external_id: string }) => {
        calls.push(`status ${id}`);
        if (liveStatus instanceof Error) throw liveStatus;
        return liveStatus;
      },
    },
  }),
}));
mock.module("@/lib/review", () => ({
  sendSubmissionToReview: async (id: string) => {
    calls.push(`send ${id}`);
    return sendResult;
  },
}));

const isolatedModule = "./review-move?isolated=move";
const { moveAriPendingToThesis } = (await import(
  isolatedModule
)) as typeof import("./review-move");

function candidate(id: string, over: Partial<Candidate> = {}): Candidate {
  return {
    id,
    creditsAwarded: null,
    teamLeadSubmissionId: null,
    project: { flaggedAt: null },
    ...over,
  };
}

beforeEach(() => {
  candidates = [candidate("a"), candidate("b")];
  queried = null;
  liveStatus = { phase: "review" };
  sendResult = { ok: true, ariId: "TH-1" };
  thesisOn = true;
  ariOn = true;
  calls.length = 0;
});

test("only open submitted rows still in ari review are ever selected", async () => {
  await moveAriPendingToThesis();
  expect(queried?.where).toMatchObject({
    status: "SUBMITTED",
    ariPhase: "review",
    ariSubmissionId: { not: null },
    OR: [{ reviewPlatform: null }, { reviewPlatform: "ari" }],
  });
});

test("a dry run lists the plan and calls nothing", async () => {
  const result = await moveAriPendingToThesis();
  expect(result).toMatchObject({ ok: true, apply: false, counts: { move: 2 } });
  expect(calls).toEqual([]);
});

test("rows that cannot move are skipped with a reason, in a dry run and when applying", async () => {
  candidates = [
    candidate("credited", { creditsAwarded: 3 }),
    candidate("mate", { teamLeadSubmissionId: "lead" }),
    candidate("flagged", { project: { flaggedAt: new Date() } }),
  ];
  for (const apply of [false, true]) {
    const result = await moveAriPendingToThesis({ apply });
    if (!result.ok) throw new Error("expected a plan");
    expect(result.rows.map((row) => row.reason)).toEqual([
      "already_credited",
      "team_member",
      "flagged",
    ]);
  }
  expect(calls).toEqual([]);
});

test("applying checks ari live, then sends, and reports each row", async () => {
  const result = await moveAriPendingToThesis({ apply: true });
  expect(result).toMatchObject({ ok: true, apply: true, counts: { moved: 2 } });
  expect(calls).toEqual(["status a", "send a", "status b", "send b"]);
});

test("a ship decided in ari since the last sync is left alone", async () => {
  liveStatus = { phase: "reviewed" };
  const result = await moveAriPendingToThesis({ apply: true });
  if (!result.ok) throw new Error("expected rows");
  expect(result.rows[0]).toEqual({
    id: "a",
    action: "skip",
    reason: "ari_phase_reviewed",
  });
  expect(calls.some((call) => call.startsWith("send"))).toBe(false);
});

test("a ship ari no longer holds is skipped for the regular sync to reopen", async () => {
  const gone = new AriApiError("gone");
  gone.code = "not_found";
  liveStatus = gone;
  const result = await moveAriPendingToThesis({ apply: true });
  expect(result).toMatchObject({ ok: true, counts: { skip: 2 } });
  expect(calls.some((call) => call.startsWith("send"))).toBe(false);
});

test("a failed send is reported and the run carries on", async () => {
  sendResult = {
    ok: false,
    error: "Thesis rejected this ship: invalid_payload (title).",
  };
  const result = await moveAriPendingToThesis({ apply: true });
  expect(result).toMatchObject({ ok: true, counts: { failed: 2 } });
  expect(calls).toEqual(["status a", "send a", "status b", "send b"]);
});

test("a ship reviewed on embassy is not moved", async () => {
  sendResult = { ok: true, ariId: null, journalReview: true };
  const result = await moveAriPendingToThesis({ apply: true });
  expect(result).toMatchObject({ ok: true, counts: { skip: 2 } });
});

test("nothing runs unless both platforms are configured", async () => {
  for (const [thesis, ari] of [
    [false, true],
    [true, false],
  ] as const) {
    thesisOn = thesis;
    ariOn = ari;
    const result = await moveAriPendingToThesis({ apply: true });
    expect(result.ok).toBe(false);
  }
  expect(queried).toBeNull();
  expect(calls).toEqual([]);
});

test("ids and limit narrow the run", async () => {
  await moveAriPendingToThesis({ ids: ["a"], limit: 1 });
  expect(queried?.where).toMatchObject({ id: { in: ["a"] } });
  expect(queried?.take).toBe(1);
});
