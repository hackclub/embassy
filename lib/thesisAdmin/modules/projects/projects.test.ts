import { beforeEach, describe, expect, mock, test } from "bun:test";
import { validate } from "../../../../tests/contracts/validate.mjs";
import {
  keyId,
  resetWorld,
  secret,
  signedRequest,
  store,
  world,
} from "../../../../tests/thesisAdminPeopleKit";
import { resetStore } from "../../../../tests/thesisAdminKit";

class ProjectAdminError extends Error {
  constructor(
    message: string,
    readonly kind: "invalid" | "conflict" | "notFound" = "conflict",
  ) {
    super(message);
  }
}

const calls: Array<{ name: string; input: Record<string, unknown> }> = [];
let failure: ProjectAdminError | null = null;
let resendResult: unknown = { sent: { ok: true } };
let pushResult: unknown = { result: { ok: true } };
const service = (name: string, result: unknown = {}) =>
  mock(async (input: Record<string, unknown>) => {
    calls.push({ name, input });
    if (failure) throw failure;
    return result;
  });

mock.module("@/lib/services/adminProjects.service", () => ({
  ProjectAdminError,
  flagProject: service("flag"),
  unflagProject: service("unflag"),
  permanentlyRejectProject: service("reject"),
  liftPermanentRejection: service("lift"),
}));
mock.module("@/lib/services/adminSubmissions.service", () => ({
  resendSubmission: mock(async () => resendResult),
  pushOneSubmissionToUnified: mock(async () => pushResult),
  revertSubmission: service("revert"),
  setSubmissionStatus: service("status"),
}));

const { handleThesisRequest } = await import("../../dispatch");
const { adminModules } = await import("../index");
const { resetPruneForTests } = await import("../../prune");
const { prisma } = await import("@/lib/prisma");

type Row = Record<string, unknown>;
const db = prisma as unknown as Record<string, Row>;

const base = "/api/thesis/v1";
const call = (request: Request) => handleThesisRequest(request, adminModules);
const ownerId = "cm4owner0100000000000000";
const projectId = "cm4proj00100000000000000";

const projectRow = {
  id: projectId,
  title: "Orbit",
  description: "a game",
  githubUrl: "https://example.com/code",
  demoUrl: null,
  thumbnailUrl: null,
  userId: ownerId,
  hackatimeProjects: ["orbit"],
  aiDeclaration: null,
  flaggedAt: null,
  permanentlyRejectedAt: null,
  updatedAt: new Date("2026-12-01T10:00:00Z"),
  user: { creditsBalance: 5 },
  submissions: [
    {
      id: "sub1",
      status: "ACCEPTED",
      ariPhase: null,
      ariDecision: null,
      ariSubmissionId: "TH-12",
      ariApprovedHours: 3,
      hackatimeHours: 3.5,
      creditsAwarded: 10,
      unifiedAirtableRecordId: null,
      unifiedSentAt: null,
      unifiedError: null,
      reviewedAt: new Date("2026-12-02T10:00:00Z"),
      createdAt: new Date("2026-12-01T10:00:00Z"),
    },
  ],
};

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  resetWorld();
  resetPruneForTests();
  calls.length = 0;
  failure = null;
  world.users = [
    {
      id: ownerId,
      slackId: "U0OWNER01",
      name: "Hidden Name",
      displayName: "Hidden",
      email: "owner@example.com",
    },
  ];
  db.project = {
    count: async () => 1,
    findMany: async () => [projectRow],
    findUnique: async () => projectRow,
  } as unknown as Row;
  const submissionRows = projectRow.submissions;
  db.submission = {
    findFirst: async () => ({ creditsAwarded: 10 }),
    findUnique: async () => submissionRows[0],
    findMany: async () => submissionRows,
  } as unknown as Row;
  db.auditLog = {
    ...db.auditLog,
    findMany: async () => [
      {
        action: "PROJECT_FLAGGED",
        description: "Flagged project",
        createdAt: new Date("2026-12-03T10:00:00Z"),
      },
    ],
  };
});

const actorFields = { actor: "boss@example.com", actorSlackId: "U0STAFF01" };
const mutate = (
  path: string,
  body: unknown,
  options: Record<string, unknown> = {},
  method = "POST",
  idempotencyKey = `idem-${Math.random().toString(36).slice(2, 12)}`,
) =>
  call(
    signedRequest({
      method,
      path: `${base}${path}`,
      body,
      idempotencyKey,
      ...actorFields,
      ...options,
    }),
  );

describe("projects reads", () => {
  test("lists projects without the real name", async () => {
    const response = await call(
      signedRequest({ path: `${base}/projects`, ...actorFields }),
    );
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("Hidden Name");
    expect(text).not.toContain("owner@example.com");
    const body = JSON.parse(text) as { data: Row[] };
    expect(body.data[0]).toMatchObject({
      id: projectId,
      status: "accepted",
      approved_hours: 3,
      ship_id: "TH-12",
      permanently_rejected: false,
    });
  });

  test("detail carries the revert shortfall and matches the contract", async () => {
    const response = await call(
      signedRequest({ path: `${base}/projects/${projectId}`, ...actorFields }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      project: { revert_shortfall: Row };
    };
    expect(body.project.revert_shortfall).toEqual({
      amount: "5",
      unit: "stamps",
    });
    expect(validate("admin-api-v1#/$defs/projectDetail", body)).toEqual([]);
  });

  test("history detail is withheld without pii", async () => {
    const get = async (pii: boolean) =>
      (await (
        await call(
          signedRequest({
            path: `${base}/projects/${projectId}`,
            role: pii ? "superadmin" : "admin",
            pii,
            ...actorFields,
          }),
        )
      ).json()) as { project: { history: Row[] } };
    expect((await get(false)).project.history[0]?.detail).toBe("");
    expect((await get(true)).project.history[0]?.detail).toBe(
      "Flagged project",
    );
  });

  test("submissions list answers the contract shape", async () => {
    const response = await call(
      signedRequest({
        path: `${base}/projects/${projectId}/submissions`,
        ...actorFields,
      }),
    );
    const body = (await response.json()) as { data: Row[] };
    expect(body.data[0]).toMatchObject({ id: "sub1", status: "accepted" });
  });
});

describe("projects writes", () => {
  test("reviewers are refused", async () => {
    const response = await mutate(
      `/projects/${projectId}/flag`,
      { reason: "suspicious" },
      { role: "reviewer" },
    );
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  test("flag runs the service as an API actor and replays idempotently", async () => {
    const send = () =>
      mutate(
        `/projects/${projectId}/flag`,
        { reason: "suspicious" },
        {},
        "POST",
        "idem-flag-1",
      );
    const first = await send();
    expect(first.status).toBe(200);
    const again = await send();
    expect(again.status).toBe(200);
    expect(calls.filter((entry) => entry.name === "flag")).toHaveLength(1);
    const input = calls[0]!.input as { actor: Row; reason: string };
    expect(input.actor.actorType).toBe("API");
    expect(input.reason).toBe("suspicious");
  });

  test("service conflicts become 409", async () => {
    failure = new ProjectAdminError("That project is already flagged.");
    const response = await mutate(`/projects/${projectId}/flag`, {
      reason: "suspicious",
    });
    expect(response.status).toBe(409);
  });

  test("permanent rejection sets and clears", async () => {
    const set = await mutate(`/projects/${projectId}/permanent_rejection`, {
      reason: "plagiarised",
    });
    expect(set.status).toBe(200);
    const clear = await mutate(
      `/projects/${projectId}/permanent_rejection`,
      undefined,
      {},
      "DELETE",
    );
    expect(clear.status).toBe(200);
    expect(calls.map((entry) => entry.name)).toEqual(["reject", "lift"]);
  });

  test("revert needs both booleans", async () => {
    const bad = await mutate("/submissions/sub1/revert", {
      reason: "wrongly approved ship",
    });
    expect(bad.status).toBe(400);
    const good = await mutate("/submissions/sub1/revert", {
      reason: "wrongly approved ship",
      reverse_credits: true,
      remove_unified: false,
    });
    expect(good.status).toBe(200);
    expect(calls[0]?.input).toMatchObject({
      reverseCredits: true,
      removeUnified: false,
    });
  });

  test("status refuses accepted and sets the others", async () => {
    const refused = await mutate("/submissions/sub1/status", {
      status: "accepted",
      reason: "pretend it was approved",
    });
    expect(refused.status).toBe(400);
    const set = await mutate("/submissions/sub1/status", {
      status: "rejected",
      reason: "does not meet the bar",
    });
    expect(set.status).toBe(200);
    expect(calls[0]?.input).toMatchObject({ status: "REJECTED" });
  });

  test("resend and unified push answer the submission", async () => {
    const resend = await mutate("/submissions/sub1/resend", {});
    expect(resend.status).toBe(200);
    const push = await mutate("/submissions/sub1/unified_push", {});
    expect(push.status).toBe(200);
    expect(store.audits).toBeDefined();
  });

  test("a failed resend or unified push never echoes the provider text", async () => {
    const leak =
      "Airtable rejected ada@example.com (Ada Real, U0NAMED01, hk_77)";
    resendResult = { sent: { ok: false, error: leak } };
    pushResult = { result: { ok: false, error: leak } };
    for (const path of [
      "/submissions/sub1/resend",
      "/submissions/sub1/unified_push",
    ]) {
      const response = await mutate(path, {});
      expect(response.status).toBe(409);
      const text = await response.text();
      for (const secretText of [
        "ada@example.com",
        "Ada Real",
        "U0NAMED01",
        "hk_77",
      ])
        expect(text).not.toContain(secretText);
    }
    resendResult = { sent: { ok: true } };
    pushResult = { result: { ok: true } };
  });
});
