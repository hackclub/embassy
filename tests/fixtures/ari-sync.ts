import { mock } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

type Ship = {
  id: string;
  userId: string;
  title: string;
  status: string;
  creditsAwarded: number | null;
  hackatimeSourceUid: string | null;
  hackatimeSourceProjects: string[];
  hackatimeSourceStartDate: string | null;
  ariSubmissionId: string | null;
  ariPhase: string | null;
  ariDecision: string | null;
  ariLastSyncAt: Date | null;
  ariSendError: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  reviewReason: string | null;
  projectId: string | null;
  [key: string]: unknown;
};

const ships: Ship[] = [];
const lines: string[] = [];
const exits: number[] = [];

const STATUS: Row = {
  "s1": { id: "ari-1", phase: "reviewed", decision: "rejected" },
  "s2": { id: "ari-2", phase: "reviewed", decision: "approved" },
  "s3": { id: "ari-3", phase: "withdrawn", decision: null },
  "s4": { id: "ari-4", phase: "under_review", decision: null },
  "s5": { id: "ari-5", phase: "reviewed", decision: "rejected" },
};

function seed(overrides: Row): Ship {
  const ship: Ship = {
    id: "s0",
    userId: "maker",
    title: "Fixture",
    status: "SUBMITTED",
    creditsAwarded: null,
    hackatimeSourceUid: "ht",
    hackatimeSourceProjects: ["source-1"],
    hackatimeSourceStartDate: "2026-09-01",
    ariSubmissionId: "ari-0",
    ariPhase: null,
    ariDecision: null,
    ariLastSyncAt: new Date("2026-10-01T00:00:00Z"),
    ariSendError: null,
    reviewedById: null,
    reviewedAt: null,
    reviewReason: null,
    projectId: "p1",
    ...overrides,
  } as Ship;
  ships.push(ship);
  return ship;
}

function projectFlags(where: Row | undefined): boolean {
  return (where?.project?.flaggedAt ?? null) === null;
}

function matches(ship: Ship, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "project") return projectFlags({ project: value });
    if (value && typeof value === "object") {
      if ("not" in value) return value.not === null ? ship[key] != null : ship[key] !== value.not;
      if ("equals" in value) return ship[key] === value.equals;
    }
    return (ship[key] ?? null) === value;
  });
}

const prisma = {
  $queryRaw: async () => [{ id: "maker" }],
  $executeRaw: async () => 0,
  $disconnect: async () => {},
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
  submission: {
    findMany: async ({ where }: Row) => ships.filter((ship) => matches(ship, where)),
    findUnique: async ({ where }: Row) => ships.find((ship) => matches(ship, where)) ?? null,
    update: async ({ where, data }: Row) => {
      const ship = ships.find((row) => matches(row, where));
      if (!ship) throw new Error("no such submission");
      Object.assign(ship, data);
      return ship;
    },
    updateMany: async ({ where, data }: Row) => {
      const rows = ships.filter((ship) => matches(ship, where));
      rows.forEach((row) => Object.assign(row, data));
      return { count: rows.length };
    },
  },
  user: {
    update: async () => ({ id: "maker", creditsBalance: 0 }),
    findUnique: async () => ({ id: "maker", creditsBalance: 0 }),
  },
  creditTransaction: { create: async ({ data }: Row) => data },
};

mock.module("../../lib/prisma", () => ({ prisma }));
mock.module("../../lib/ari", () => ({
  isAriEnabled: () => true,
  getAriClient: () => ({
    ships: {
      status: async ({ external_id }: Row) => {
        const status = STATUS[external_id];
        if (!status) {
          const err = new Error("no such ship") as Error & { code?: string };
          err.code = "not_found";
          throw err;
        }
        return status;
      },
    },
  }),
  sendSubmissionToAri: async () => ({ ok: true, ariId: "ari-new" }),
  withdrawSubmissionFromAri: async () => {},
}));
mock.module("../../lib/submission-accounting", () => ({
  lockSubmissionUser: async () => {},
  reverseSubmissionCredits: async () => {},
}));

const realLog = console.log;
console.log = (...args: unknown[]) => { lines.push(args.join(" ")); };
const realWarn = console.warn;
console.warn = (...args: unknown[]) => { lines.push(args.join(" ")); };
const realError = console.error;
console.error = (...args: unknown[]) => { lines.push(args.join(" ")); };
const realExit = process.exit;
process.exit = ((code?: number) => {
  exits.push(code ?? 0);
  return undefined as never;
}) as typeof process.exit;

seed({ id: "s1", ariPhase: "under_review", ariDecision: null });
seed({ id: "s2", ariPhase: null, ariDecision: null });
seed({ id: "s3", ariPhase: "review" });
seed({ id: "s4", ariPhase: null });
seed({ id: "s5", ariPhase: "reviewed", ariDecision: "rejected" });

process.env.FEATURE_ARI = "true";
process.env.ARI_PROGRAM_ID = "program";
process.env.ARI_SIGNING_SECRET = "signing";
process.env.ARI_WEBHOOK_SECRET = "webhook";

// Held in a variable so the type checker does not resolve it. scripts/ is
// deliberately excluded from the Docker build context, so a literal specifier makes
// `next build` fail with TS2307 in the container while passing on every machine that
// has the repo checked out. This is a runtime import of a CLI entry point, not a
// module the app depends on, so it has no types to check.
const SYNC_ARI_ENTRY = "../../scripts/sync-ari";
await import(SYNC_ARI_ENTRY);

console.log = realLog;
console.warn = realWarn;
console.error = realError;
process.exit = realExit;

function rejections(id: string): string[] {
  return lines.filter((line) => line.includes(id) && line.includes("rejected by Ari"));
}

const failures: string[] = [];
function check(name: string, run: () => void) {
  try {
    run();
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

check("a ship ari rejected and no webhook reached us is reopened as rejected", () => {
  const ship = ships.find((row) => row.id === "s1")!;
  assert.equal(ship.status, "REJECTED");
  assert.equal(ship.ariDecision, "rejected");
  assert.deepEqual(rejections("s1").length, 1, `expected one rejection log, got: ${JSON.stringify(rejections("s1"))}`);
  assert.ok(lines.some((line) => line.includes("marked rejected 1")), "the run summary did not count the rejection");
});

check("a ship ari already recorded as rejected is not logged a second time", () => {
  assert.deepEqual(rejections("s5"), [], "a ship whose decision was already stored logged a rejection again");
});

check("an approval ari holds and we have not settled is still called out", () => {
  const ship = ships.find((row) => row.id === "s2")!;
  assert.equal(ship.ariDecision, "approved");
  assert.equal(ship.status, "SUBMITTED");
  assert.ok(
    lines.some((line) => line.includes("approved in Ari but not settled here")),
    "the awaitingApproval warning did not fire",
  );
});

check("a withdrawn ship is reopened for resend", () => {
  const ship = ships.find((row) => row.id === "s3")!;
  assert.equal(ship.status, "REJECTED");
  assert.equal(ship.ariPhase, "withdrawn");
  assert.ok(lines.some((line) => line.includes('s3 "Fixture" withdrawn in Ari')));
});

check("a pending ship keeps its decision untouched", () => {
  const ship = ships.find((row) => row.id === "s4")!;
  assert.equal(ship.ariPhase, "under_review");
  assert.equal(ship.ariDecision, null);
});

check("the rejection log exists once, not once live and once dead", () => {
  const source = readFileSync(
    fileURLToPath(new URL("../../scripts/sync-ari.ts", import.meta.url)),
    "utf8",
  );
  const lines = source.split("\n").filter((line) => line.includes("rejected by Ari"));
  assert.equal(
    lines.length,
    1,
    `the rejection message is written ${lines.length} times; one of them is on a branch nothing reaches`,
  );
  assert.ok(
    !/data\.status\b/.test(source),
    "the pull patch object is read for a status key nothing ever writes to it",
  );
});

check("the run reported no failures", () => {
  assert.deepEqual(exits, [], "the script called process.exit");
  assert.ok(!lines.some((line) => line.includes("item(s) failed this run")), "the run reported a failure");
});

if (failures.length) {
  realWarn.call(console, failures.join("\n"));
  throw new Error(failures.join("\n"));
}
console.log("Ari sync checks passed");
