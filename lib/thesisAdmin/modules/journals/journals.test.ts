import { beforeEach, describe, expect, mock, test } from "bun:test";
import {
  keyId,
  resetWorld,
  secret,
  signedRequest,
  world,
} from "../../../../tests/thesisAdminPeopleKit";
import { resetStore } from "../../../../tests/thesisAdminKit";

const decisions: Array<{
  actorId: string;
  submissionId: string;
  input: object;
}> = [];
let outcome: { ok: true; message: string } | { ok: false; error: string } = {
  ok: true,
  message: "done",
};
mock.module("@/lib/services/journalReview.service", () => ({
  decideJournalReview: async (
    actorId: string,
    submissionId: string,
    input: object,
  ) => {
    decisions.push({ actorId, submissionId, input });
    return outcome;
  },
}));

process.env.FEATURE_JOURNAL_REVIEW = "true";
const { handleThesisRequest } = await import("../../dispatch");
const { adminModules } = await import("../index");
const { resetPruneForTests } = await import("../../prune");
const { prisma } = await import("@/lib/prisma");

type Row = Record<string, unknown>;
const db = prisma as unknown as Record<string, Row>;
const base = "/api/thesis/v1";
const call = (request: Request) => handleThesisRequest(request, adminModules);
const makerId = "cm4maker0100000000000000";

const journalRow = {
  id: "sub1",
  userId: makerId,
  title: "Orbit",
  status: "SUBMITTED",
  createdAt: new Date("2026-12-01T10:00:00Z"),
  reviewedAt: null,
  journalHours: 4,
  ariApprovedHours: null,
  ariDecision: null,
  creditsAwarded: null,
  unifiedAirtableRecordId: null,
  unifiedError: null,
  projectId: "p1",
  project: { id: "p1", title: "Orbit", flaggedAt: null },
  _count: { teammates: 0 },
  journalMarkdown: "# notes",
  journalUrl: null,
};

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  resetWorld();
  resetPruneForTests();
  decisions.length = 0;
  outcome = { ok: true, message: "done" };
  world.users = [
    {
      id: makerId,
      slackId: "U0MAKER01",
      name: "Hidden Name",
      displayName: "Hidden",
      email: "maker@example.com",
    },
    { id: "staff1", slackId: "U0STAFF01", email: "boss@example.com" },
  ];
  db.submission = {
    count: async () => 1,
    findMany: async () => [journalRow],
    findFirst: async () => journalRow,
    findUnique: async () => journalRow,
  } as unknown as Row;
  db.journalEntry = { findMany: async () => [] } as unknown as Row;
});

const actorFields = { actor: "boss@example.com", actorSlackId: "U0STAFF01" };
const decide = (body: unknown, options: Record<string, unknown> = {}) =>
  call(
    signedRequest({
      method: "POST",
      path: `${base}/journals/sub1/decision`,
      body,
      idempotencyKey: `idem-${Math.random().toString(36).slice(2, 12)}`,
      ...actorFields,
      ...options,
    }),
  );

describe("journals", () => {
  test("lists the queue without real names", async () => {
    const response = await call(
      signedRequest({ path: `${base}/journals`, ...actorFields }),
    );
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("Hidden Name");
    expect(text).not.toContain("maker@example.com");
    const body = JSON.parse(text) as { data: Row[] };
    expect(body.data[0]).toMatchObject({ submission_id: "sub1" });
  });

  test("reviewers cannot decide", async () => {
    const response = await decide(
      { decision: "reject", note_to_maker: "no" },
      { role: "reviewer" },
    );
    expect(response.status).toBe(403);
    expect(decisions).toHaveLength(0);
  });

  test("passes the decision to the service with the acting user", async () => {
    const response = await decide({
      decision: "approve",
      approved_hours: 3.5,
      teammate_hours: { sub2: 2 },
    });
    expect(response.status).toBe(200);
    expect(decisions[0]).toMatchObject({
      actorId: "staff1",
      submissionId: "sub1",
      input: {
        kind: "approve",
        approvedHours: "3.5",
        teammateHours: { sub2: "2" },
      },
    });
  });

  test("a refused decision is a 409", async () => {
    outcome = { ok: false, error: "already decided" };
    const response = await decide({ decision: "reject", note_to_maker: "no" });
    expect(response.status).toBe(409);
  });
});
