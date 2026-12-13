import { beforeEach, describe, expect, test } from "bun:test";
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
const { buildCapabilities, contractVersion } =
  await import("../../capabilities");
const { resetPruneForTests } = await import("../../prune");
const { prisma } = await import("@/lib/prisma");

type Row = Record<string, unknown>;
const db = prisma as unknown as Record<string, Row>;

const path = "/api/thesis/v1/submissions/reconcile";
const call = (request: Request) => handleThesisRequest(request, adminModules);

function row(index: number, over: Row = {}): Row {
  return {
    id: `sub${index}`,
    status: "SUBMITTED",
    ariSubmissionId: `TH-${index}`,
    ariPhase: "review",
    ariDecision: null,
    reviewSequence: 2,
    updatedAt: new Date(Date.UTC(2026, 11, index, 12, 0, 0, 250)),
    // columns the select leaves out; they must never reach the response
    title: "Orbit",
    userId: "cm4owner",
    user: { email: "owner@example.com", name: "Hidden Name" },
    ...over,
  };
}

let rows: Row[] = [];
let findManyArgs: Row[] = [];
let countArgs: Row[] = [];

function installSubmissions(): void {
  db.submission = {
    findMany: async (args: Row) => {
      findManyArgs.push(args);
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
    count: async (args: Row) => {
      countArgs.push(args);
      return rows.length;
    },
  } as unknown as Row;
}

const get = (query = "", role: "admin" | "reviewer" | "system" = "system") =>
  call(signedRequest({ path, query, role }));

type Page = { data: Row[]; next_cursor: string | null; total: number };

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  resetWorld();
  resetPruneForTests();
  store.users = [];
  rows = [row(1), row(2), row(3)];
  findManyArgs = [];
  countArgs = [];
  installSubmissions();
});

describe("reconcile route", () => {
  test("the system and admin roles read the contract shape", async () => {
    for (const role of ["system", "admin"] as const) {
      const response = await get("", role);
      expect(response.status).toBe(200);
      const body = (await response.json()) as Page;
      expect(body.total).toBe(3);
      expect(body.next_cursor).toBeNull();
      expect(body.data[0]).toEqual({
        ship_id: "TH-1",
        external_id: "sub1",
        status: "submitted",
        phase: "review",
        decision: null,
        applied_sequence: 2,
        updated_at: "2026-12-01T12:00:00Z",
      });
    }
  });

  test("a decided row and an untracked sequence keep their nulls", async () => {
    rows = [
      row(1, {
        status: "ACCEPTED",
        ariPhase: "reviewed",
        ariDecision: "approved",
        reviewSequence: null,
      }),
    ];
    const body = (await (await get()).json()) as Page;
    expect(body.data[0]).toMatchObject({
      status: "accepted",
      phase: "reviewed",
      decision: "approved",
      applied_sequence: null,
    });
  });

  test("nothing about the maker or the project is returned", async () => {
    const text = JSON.stringify(await (await get()).json());
    for (const leak of [
      "owner@example.com",
      "Hidden Name",
      "Orbit",
      "cm4owner",
    ])
      expect(text).not.toContain(leak);
  });

  test("it reads open thesis ships plus the 200 newest decided in 14 days", async () => {
    await get();
    const [decidedQuery, pageQuery] = findManyArgs;
    expect(decidedQuery?.take).toBe(200);
    expect(JSON.stringify(decidedQuery?.where)).toContain('"ACCEPTED"');
    expect(JSON.stringify(decidedQuery?.where)).toContain(
      '"reviewPlatform":"thesis"',
    );
    const floor = (
      (decidedQuery?.where as Row).updatedAt as { gte: Date }
    ).gte.getTime();
    const expected = Date.now() - 14 * 24 * 60 * 60 * 1000;
    expect(Math.abs(floor - expected)).toBeLessThan(5000);
    expect(JSON.stringify(pageQuery?.where)).toContain('"SUBMITTED"');
    expect(JSON.stringify(pageQuery?.where)).toContain('"FRAUD_REVIEW"');
    expect(JSON.stringify(pageQuery?.where)).toContain(
      '"teamLeadSubmissionId":null',
    );
    expect(pageQuery?.orderBy).toEqual([{ updatedAt: "desc" }, { id: "asc" }]);
    expect(countArgs).toHaveLength(1);
  });

  test("a limit pages with a cursor and total stays the full count", async () => {
    const first = (await (await get("limit=2")).json()) as Page;
    expect(first.data.map((entry) => entry.external_id)).toEqual([
      "sub1",
      "sub2",
    ]);
    expect(first.next_cursor).not.toBeNull();
    expect(first.total).toBe(3);
    const second = (await (
      await get(`limit=2&cursor=${first.next_cursor}`)
    ).json()) as Page;
    expect(second.data.map((entry) => entry.external_id)).toEqual(["sub3"]);
    expect(second.next_cursor).toBeNull();
  });

  test("a bad cursor is a 400", async () => {
    expect((await get("cursor=nope")).status).toBe(400);
  });

  test("capabilities lists the module and the contract version moved up a minor", () => {
    const capabilities = buildCapabilities(adminModules);
    expect(contractVersion).toBe("1.2");
    expect(capabilities.contract_version).toBe("1.2");
    expect(
      capabilities.modules.find((entry) => entry.key === "reconcile"),
    ).toEqual({
      key: "reconcile",
      actions: ["list"],
      statuses: ["submitted", "fraud_review", "accepted", "rejected"],
    });
  });
});
