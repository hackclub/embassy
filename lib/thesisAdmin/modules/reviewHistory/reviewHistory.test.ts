import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { validate } from "../../../../tests/contracts/validate.mjs";
import {
  keyId,
  resetWorld,
  secret,
  signedRequest,
  store,
} from "../../../../tests/thesisAdminPeopleKit";
import { resetStore } from "../../../../tests/thesisAdminKit";

const { handleThesisRequest } = await import("../../dispatch");
const { adminModules } = await import("../index");
const { resetPruneForTests } = await import("../../prune");
const { revertedReason } = await import("@/lib/review-webhook/shared");
const { prisma } = await import("@/lib/prisma");

type Row = Record<string, unknown>;
const db = prisma as unknown as Record<string, Row>;

const path = "/api/thesis/v1/review-history";
const call = (request: Request) => handleThesisRequest(request, adminModules);
const actor = { actor: "boss@example.com", actorSlackId: "U0STAFF01" };

const project = {
  description: "a game",
  githubUrl: "https://example.com/code",
  demoUrl: "https://example.com/play",
  thumbnailUrl: "https://example.com/thumb.png",
  track: "software",
  permanentlyRejectedAt: null,
};

function row(index: number, over: Row = {}): Row {
  return {
    id: `sub${index}`,
    title: `Orbit ${index}`,
    description: null,
    url: null,
    createdAt: new Date(Date.UTC(2026, 10, index, 10)),
    updatedAt: new Date(Date.UTC(2026, 10, index, 12)),
    reviewedAt: new Date(Date.UTC(2026, 10, index, 11, 0, 0, 500)),
    reviewReason: "Nicely done.",
    ariPhase: "reviewed",
    ariDecision: "approved",
    ariApprovedHours: 3.5,
    ariTechnicalFeatures: "a physics engine",
    ariHackatimeProjects: "orbit 11/1-11/9",
    ariDeflationReason: null,
    ariHoursReasoning: null,
    ariAdditionalJustification: null,
    hackatimeHours: 4,
    hackatimeSourceProjects: ["orbit"],
    project,
    // columns the select leaves out; they must never reach the response
    userId: "cm4owner",
    user: { email: "owner@example.com", name: "Hidden Name" },
    noteForReviewer: "secret note",
    ...over,
  };
}

let rows: Row[] = [];
let lastArgs: Row = {};

function installSubmissions(): void {
  db.submission = {
    findMany: async (args: Row) => {
      lastArgs = args;
      const select = args.select as Row;
      const skip = (args.skip as number) ?? 0;
      return rows
        .slice(skip, skip + (args.take as number))
        .map((source) =>
          Object.fromEntries(
            Object.keys(select).map((key) => [key, source[key]]),
          ),
        );
    },
  } as unknown as Row;
}

const get = (
  query = "",
  role: "superadmin" | "admin" | "reviewer" | "system" = "admin",
) =>
  call(
    signedRequest({
      path,
      query,
      role,
      pii: role === "superadmin",
      ...actor,
    }),
  );

type Page = { records: Row[]; next_cursor: string | null };

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  resetWorld();
  resetPruneForTests();
  store.users = [];
  rows = [row(1), row(2), row(3)];
  lastArgs = {};
  installSubmissions();
});

describe("review history route", () => {
  test("an admin reads records that match the contract", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    const body = (await response.json()) as Page;
    expect(body.next_cursor).toBeNull();
    expect(body.records).toHaveLength(3);
    expect(validate("admin-api-v1#/$defs/reviewHistoryPage", body)).toEqual([]);
  });

  test("a record carries what ingest sent, so history and new ships line up", async () => {
    const body = (await (await get()).json()) as Page;
    expect(body.records[0]).toMatchObject({
      external_id: "sub1",
      version: 1,
      submitted_at: "2026-11-01T10:00:00Z",
      ship: {
        title: "Orbit 1",
        description: "a game",
        track: "software",
        repo_url: "https://example.com/code",
        demo_url: "https://example.com/play",
        thumbnail_url: "https://example.com/thumb.png",
        hackatime_projects: ["orbit"],
        authors: [],
      },
      status: {
        external_id: "sub1",
        version: 1,
        phase: "reviewed",
        decision: "approved",
        stage: "final",
        permanent: false,
        updated_at: "2026-11-01T11:00:00Z",
        fraud: null,
      },
    });
    const status = body.records[0]?.status as {
      review: Row;
      stages: Row[];
    };
    expect(status.review).toMatchObject({
      note_to_maker: "Nicely done.",
      reviewer: null,
      approved_seconds: 12600,
      approved_hours: 3.5,
    });
    expect(status.stages[0]).toMatchObject({
      stage: "t2",
      decision: "approved",
      reviewer: { email: "", slack_id: null, name: "Ari reviewer" },
      hours: { tracked_seconds: 14400, approved_seconds: 12600 },
    });
  });

  test("changes, rejection, revert and withdrawal each become one record", async () => {
    rows = [
      row(1, { ariDecision: "changes", ariApprovedHours: null }),
      row(2, {
        ariDecision: "rejected",
        ariApprovedHours: null,
        project: { ...project, permanentlyRejectedAt: new Date() },
      }),
      row(3, { ariDecision: "changes", reviewReason: revertedReason }),
      row(4, { ariPhase: "withdrawn", ariDecision: null }),
    ];
    const body = (await (await get()).json()) as Page;
    expect(validate("admin-api-v1#/$defs/reviewHistoryPage", body)).toEqual([]);
    const statuses = body.records.map((record) => record.status as Row);
    expect(statuses.map((status) => [status.phase, status.decision])).toEqual([
      ["reviewed", "changes"],
      ["reviewed", "rejected"],
      ["reverted", null],
      ["withdrawn", null],
    ]);
    expect(statuses[1]?.permanent).toBe(true);
    expect(statuses[0]?.permanent).toBe(false);
    expect(statuses[2]?.review).toBeNull();
    expect((statuses[0]?.review as Row).approved_seconds).toBe(0);
  });

  test("only finished ships outside thesis and not teammate copies are read", async () => {
    await get();
    expect(JSON.stringify(lastArgs.where)).toContain(
      '"teamLeadSubmissionId":null',
    );
    expect(JSON.stringify(lastArgs.where)).toContain('"not":"thesis"');
    expect(JSON.stringify(lastArgs.where)).toContain('"ariPhase":"reviewed"');
    expect(lastArgs.orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
  });

  test("pages with an opaque cursor until the last record", async () => {
    const first = (await (await get("limit=2")).json()) as Page;
    expect(first.records.map((record) => record.external_id)).toEqual([
      "sub1",
      "sub2",
    ]);
    expect(first.next_cursor).toBeString();
    const second = (await (
      await get(`cursor=${first.next_cursor}&limit=2`)
    ).json()) as Page;
    expect(second.records.map((record) => record.external_id)).toEqual([
      "sub3",
    ]);
    expect(second.next_cursor).toBeNull();
  });

  test("a limit above 200 or a bad cursor is invalid", async () => {
    expect((await get("limit=201")).status).toBe(400);
    expect((await get("cursor=not-a-cursor")).status).toBe(400);
  });

  test("no personal data reaches the response, even for a superadmin", async () => {
    for (const role of ["admin", "superadmin"] as const) {
      const text = await (await get("", role)).text();
      for (const leak of [
        "owner@example.com",
        "Hidden Name",
        "secret note",
        "cm4owner",
      ]) {
        expect(text).not.toContain(leak);
      }
    }
    expect(Object.keys(lastArgs.select as Row)).not.toContain("user");
  });

  test("a reviewer and the system role are refused", async () => {
    expect((await get("", "reviewer")).status).toBe(403);
    expect((await get("", "system")).status).toBe(403);
    expect(lastArgs).toEqual({});
  });

  test("capabilities declare the module and the fixture matches the contract", async () => {
    const response = await call(
      signedRequest({ path: "/api/thesis/v1/capabilities", ...actor }),
    );
    const caps = (await response.json()) as {
      modules: { key: string; actions: string[] }[];
    };
    expect(caps.modules.find((item) => item.key === "review_history")).toEqual({
      key: "review_history",
      actions: ["list"],
    });
    const fixture = JSON.parse(
      readFileSync(
        new URL(
          "../../../../tests/contracts/fixtures/admin-api/review-history.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as { schema: string; body: unknown };
    expect(validate(fixture.schema, fixture.body)).toEqual([]);
  });
});
