import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

type Row = Record<string, unknown>;

let stored: Row | null;
let dips: Row[];
let verdict: Row;
let entries: Row[];
const auditLog = mock<(params: unknown) => Promise<undefined>>(
  async () => undefined,
);
const settleApproved = mock<(input: unknown) => Promise<unknown>>(async () => ({
  already: false,
  id: "sub-1",
  title: "Thing",
  credits: 40,
  unified: { ok: true, recordId: "rec1" },
}));
const findSubmission = mock(async () => stored);
const updateProject = mock<(input: unknown) => Promise<undefined>>(async () => undefined);

mock.module("@/lib/audit", () => ({ auditLog }));
mock.module("@/lib/prisma", () => ({
  prisma: { submission: { findUnique: findSubmission }, project: { update: updateProject } },
}));
const realDoubleDip = await import("@/lib/double-dip");
mock.module("@/lib/double-dip", () => ({
  ...realDoubleDip,
  loadYswsEntries: async () => entries,
}));
mock.module("@/lib/double-dip-foreign", () => ({
  findForeignDoubleDips: async () => dips,
}));
mock.module("@/lib/double-dip-new-hours", () => ({
  judgeDoubleDip: async () => verdict,
  trackingStartDay: () => "2026-07-10",
}));
const realSettle = await import("@/lib/services/settleApproved.service");
mock.module("@/lib/services/settleApproved.service", () => ({
  ...realSettle,
  settleApproved,
}));
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({
    allowed: true,
    remaining: 1,
    resetTime: Date.now() + 60_000,
    totalRequests: 1,
  }),
}));

const { registerReinstateTools } = await import("./reinstate-tools");

type Handler = (args: Record<string, unknown>) => Promise<{
  structuredContent: Record<string, unknown>;
}>;

function tool(role: McpActor["role"] = "SUPERADMIN"): Handler {
  let handler: Handler | undefined;
  const server = {
    registerTool(name: string, _definition: unknown, callback: Handler) {
      if (name === "reinstate_double_dip_submission") handler = callback;
    },
  } as unknown as McpServer;
  registerReinstateTools(server, {
    userId: "admin-1",
    role,
    scopes: ["admin:read", "admin:write"],
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  });
  if (!handler) throw new Error("tool was not registered");
  return handler;
}

const rejected: Row = {
  id: "sub-1",
  userId: "maker",
  title: "Thing",
  status: "REJECTED",
  creditsAwarded: null,
  reviewReason: "Double-dip: this project already appears elsewhere.",
  ariPhase: "reviewed",
  ariDecision: "approved",
  projectId: "p1",
  hackatimeSourceProjects: ["thing"],
  unifiedAirtableRecordId: null,
  unifiedSentAt: null,
  project: { githubUrl: "https://github.com/a/b", demoUrl: null },
};

beforeEach(() => {
  auditLog.mockClear();
  settleApproved.mockClear();
  updateProject.mockClear();
  entries = [{ id: "rec1" }];
  stored = { ...rejected };
  dips = [{ ysws: "Other", matchedOn: "code_url", approvedAt: 1_700_000_000 }];
  verdict = {
    allowed: true,
    newHours: 6.5,
    since: "2026-11-01",
    justification: "ok",
  };
});

describe("reinstate_double_dip_submission", () => {
  test("refuses anyone below superadmin", async () => {
    await expect(tool("ADMIN")({ submissionId: "sub-1" })).rejects.toThrow(
      "Only superadmins",
    );
    expect(settleApproved).not.toHaveBeenCalled();
  });

  test("refuses shapes that are not an old double-dip rejection and writes nothing", async () => {
    const shapes: Row[] = [
      { reviewReason: "Not enough hours." },
      { status: "ACCEPTED", creditsAwarded: 10 },
      { creditsAwarded: 10 },
      { ariDecision: "rejected" },
    ];
    for (const shape of shapes) {
      stored = { ...rejected, ...shape };
      await expect(tool()({ submissionId: "sub-1" })).rejects.toThrow(
        "Refused",
      );
    }
    stored = null;
    await expect(tool()({ submissionId: "sub-1" })).rejects.toThrow(
      "not found",
    );
    expect(settleApproved).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("refuses when the new tracked time is below the bar", async () => {
    verdict = {
      allowed: false,
      error: "Only 1.5 new hours were tracked since 2026-11-01.",
    };
    await expect(tool()({ submissionId: "sub-1" })).rejects.toThrow(
      "Only 1.5 new hours",
    );
    expect(settleApproved).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("reinstates and clears the flag before settling when the match no longer exists", async () => {
    dips = [];
    settleApproved.mockImplementationOnce(async () => {
      expect(updateProject).toHaveBeenCalledTimes(1);
      return { already: false, credits: 40, unified: { ok: true, recordId: "rec1" } };
    });
    const result = await tool()({ submissionId: "sub-1" });
    expect(settleApproved).toHaveBeenCalledTimes(1);
    expect(updateProject.mock.calls[0]?.[0]).toMatchObject({
      where: { id: "p1" },
      data: { doubleDipYsws: null, doubleDipMatchedOn: null },
    });
    expect(result.structuredContent).toMatchObject({ newHours: null, since: null, credits: 40 });
    expect(auditLog).toHaveBeenCalledTimes(1);
  });

  test("refuses when the list of approved projects could not be read", async () => {
    dips = [];
    entries = [];
    await expect(tool()({ submissionId: "sub-1" })).rejects.toThrow("could not be read");
    expect(settleApproved).not.toHaveBeenCalled();
    expect(updateProject).not.toHaveBeenCalled();
  });

  test("settles with the reinstate flag, audits, and returns the push result", async () => {
    const result = await tool()({ submissionId: "sub-1" });

    expect(settleApproved).toHaveBeenCalledWith({
      submissionId: "sub-1",
      validZine: false,
      allowDoubleDipReinstate: true,
      actor: { id: "admin-1", actorType: "ADMIN" },
    });
    expect(result.structuredContent).toEqual({
      submissionId: "sub-1",
      newHours: 6.5,
      since: "2026-11-01",
      credits: 40,
      unified: { ok: true, recordId: "rec1" },
    });
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({
      action: "SUBMISSION_DOUBLE_DIP_REINSTATED",
      actor: "admin-1",
    });
  });
});
