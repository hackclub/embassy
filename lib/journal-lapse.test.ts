import { beforeEach, describe, expect, it, mock } from "bun:test";

type Clip = { id: string; name: string; durationSeconds: number };
type Row = {
  journalEntryId: string;
  lapseTimelapseId: string;
  durationSeconds: number;
  name: string;
};

let listResult: unknown = { kind: "ok", timelapses: [] as Clip[] };
let rows: Row[] = [];
let unrecorded: number | null = null;
let entryExists = true;
let priorShipAt: Date | null = null;
let shipStatus = "ACCEPTED";
let onLock = () => {};
let windowRows: unknown[] = [];

type ClipWhere = {
  journalEntryId: string;
  lapseTimelapseId: { in: string[]; notIn: string[] };
  NOT: { journalEntryId: string };
};

const clipTable = {
  findFirst: async ({ where }: { where: ClipWhere }) =>
    rows.find(
      (row) =>
        where.lapseTimelapseId.in.includes(row.lapseTimelapseId) &&
        row.journalEntryId !== where.NOT.journalEntryId,
    ) ?? null,
  deleteMany: async ({ where }: { where: ClipWhere }) => {
    rows = rows.filter(
      (row) =>
        row.journalEntryId !== where.journalEntryId ||
        where.lapseTimelapseId.notIn.includes(row.lapseTimelapseId),
    );
  },
  findMany: async ({ where }: { where: ClipWhere }) =>
    rows.filter((row) => row.journalEntryId === where.journalEntryId),
  update: async ({ where, data }: { where: { lapseTimelapseId: string }; data: Partial<Row> }) => {
    Object.assign(rows.find((row) => row.lapseTimelapseId === where.lapseTimelapseId)!, data);
  },
  create: async ({ data }: { data: Row }) => {
    rows.push({ ...data });
  },
};
const entryTable = {
  findFirst: async () =>
    entryExists
      ? { id: "entry1", projectId: "p1", createdAt: new Date("2026-12-02T00:00:00Z") }
      : null,
  findMany: async () => windowRows,
  update: async ({ data }: { data: { unrecordedSeconds: number } }) => {
    unrecorded = data.unrecordedSeconds;
  },
};

const submissionTable = {
  findMany: async () =>
    priorShipAt
      ? [
          {
            id: "prior",
            createdAt: priorShipAt,
            status: shipStatus,
            creditsAwarded: null,
            reshipBaselineHours: null,
            countedShipIds: [],
          },
        ]
      : [],
};
mock.module("@/lib/prisma", () => ({
  prisma: {
    journalEntry: entryTable,
    journalEntryLapse: clipTable,
    submission: submissionTable,
    $transaction: async (run: (tx: unknown) => unknown) =>
      run({ journalEntry: entryTable, journalEntryLapse: clipTable, submission: submissionTable }),
  },
}));
mock.module("@/lib/lapse", () => ({
  lapseMaxClipsPerEntry: 10,
  listOwnTimelapses: async () => listResult,
}));
mock.module("@/lib/submission-accounting", () => ({
  minimumShipSeconds: 7200,
  lockSubmissionUser: async () => onLock(),
}));

const {
  attachLapsesToEntry,
  hardwareJournalSeconds,
  entrySeconds, journalSeconds,
  shortOfMinimumJournalTime
} =
  await import("./journal-lapse");

const owned: Clip[] = [
  { id: "a", name: "first", durationSeconds: 1800 },
  { id: "b", name: "second", durationSeconds: 3600 }
];

beforeEach(() => {
  listResult = { kind: "ok", timelapses: owned };
  rows = [];
  unrecorded = null;
  entryExists = true;
  priorShipAt = null;
  shipStatus = "ACCEPTED";
  onLock = () => {};
  windowRows = [];
});

const attach = (timelapseIds: string[], unrecordedSeconds = 0) =>
  attachLapsesToEntry({ userId: "u1", entryId: "entry1", timelapseIds, unrecordedSeconds });

describe("attachLapsesToEntry ownership", () => {
  it("refuses a clip that is not in the maker's own list", async () => {
    const result = await attach(["a", "someone-elses"]);
    expect(result.ok).toBe(false);
    expect(rows).toEqual([]);
  });

  it("refuses when Lapse is not linked or expired", async () => {
    listResult = { kind: "notLinked" };
    const notLinked = await attach(["a"]);
    expect(!notLinked.ok && notLinked.error).toContain("Connect your Lapse");
    listResult = { kind: "expired" };
    const expired = await attach(["a"]);
    expect(!expired.ok && expired.error).toContain("expired");
  });

  it("stores Lapse's duration and name, deduped, never pasted values", async () => {
    const result = await attach(["a", "a", "b"], 300);
    expect(result).toEqual({ ok: true, clipSeconds: 5400, totalSeconds: 5700 });
    expect(rows.map((row) => [row.lapseTimelapseId, row.durationSeconds, row.name])).toEqual([
      ["a", 1800, "first"],
      ["b", 3600, "second"]
    ]);
    expect(unrecorded).toBe(300);
  });

  it("refuses more than ten clips", async () => {
    const result = await attach(Array.from({ length: 11 }, (_, index) => `c${index}`));
    expect(result.ok).toBe(false);
  });

  it("refuses a negative unrecorded time", async () => {
    expect((await attach([], -5)).ok).toBe(false);
  });
});

describe("attachLapsesToEntry uniqueness and edits", () => {
  it("refuses a clip already on another entry", async () => {
    rows = [{ journalEntryId: "other", lapseTimelapseId: "a", durationSeconds: 1, name: "x" }];
    const result = await attach(["a"]);
    expect(!result.ok && result.error).toContain("already attached");
    expect(rows).toHaveLength(1);
  });

  it("replaces the set on edit", async () => {
    await attach(["a", "b"]);
    await attach(["b"], 60);
    expect(rows.map((row) => row.lapseTimelapseId)).toEqual(["b"]);
    expect(unrecorded).toBe(60);
  });

  it("refuses when a ship lands between the check and the write", async () => {
    rows = [{ journalEntryId: "entry1", lapseTimelapseId: "a", durationSeconds: 1800, name: "first" }];
    for (const status of ["SUBMITTED", "ACCEPTED"]) {
      shipStatus = status;
      priorShipAt = null;
      onLock = () => {
        priorShipAt = new Date("2026-12-03T00:00:00Z");
      };
      expect((await attach(["b"])).ok).toBe(false);
      expect(rows.map((row) => row.lapseTimelapseId)).toEqual(["a"]);
    }
  });

  it("turns a unique violation race into the same clear error", async () => {
    const { Prisma } = await import("@/generated/prisma/client");
    clipTable.create = async () => {
      throw new Prisma.PrismaClientKnownRequestError("dup", {
        code: "P2002",
        clientVersion: "test"
      });
    };
    const result = await attach(["a"]);
    expect(!result.ok && result.error).toContain("already attached");
  });
});

describe("entry time", () => {
  it("sums clips plus unrecorded time", () => {
    expect(
      entrySeconds({
        unrecordedSeconds: 600,
        lapses: [{ durationSeconds: 1800 }, { durationSeconds: 600 }]
      })
    ).toBe(3000);
    expect(entrySeconds({})).toBe(0);
    expect(journalSeconds([{ unrecordedSeconds: 60 }, { lapses: [{ durationSeconds: 60 }] }])).toBe(
      120
    );
  });

  it("applies the two hour minimum to journal time", () => {
    expect(shortOfMinimumJournalTime(7200)).toBeNull();
    expect(shortOfMinimumJournalTime(5400)).toContain("1h 30m");
    expect(shortOfMinimumJournalTime(5400)).not.toContain("Hackatime");
  });
});

describe("hardware shippable time", () => {
  it("adds lapse and unrecorded time of entries in the ship window", async () => {
    priorShipAt = new Date("2026-12-01T00:00:00Z");
    windowRows = [
      { createdAt: new Date("2026-11-01"), updatedAt: new Date("2026-11-01"), unrecordedSeconds: 9000, lapses: [] },
      { createdAt: new Date("2026-12-05"), updatedAt: new Date("2026-12-05"), unrecordedSeconds: 600, lapses: [{ durationSeconds: 3600, createdAt: new Date("2026-12-05") }] },
      { createdAt: new Date("2026-12-06"), updatedAt: new Date("2026-12-06"), unrecordedSeconds: 0, lapses: [{ durationSeconds: 3000, createdAt: new Date("2026-12-05") }] }
    ];
    const result = await hardwareJournalSeconds("u1", "p1");
    expect(result).toEqual({
      seconds: 7200,
      entries: 2,
      unclear: false,
      newestAt: new Date("2026-12-06"),
    });
    expect(shortOfMinimumJournalTime(result.seconds)).toBeNull();
  });

  it("falls short of the minimum without enough journal time", async () => {
    windowRows = [{ createdAt: new Date("2026-12-05"), updatedAt: new Date("2026-12-05"), unrecordedSeconds: 600, lapses: [{ durationSeconds: 3000, createdAt: new Date("2026-12-05") }] }];
    const result = await hardwareJournalSeconds("u1", "p1");
    expect(shortOfMinimumJournalTime(result.seconds)).toContain("1h 0m");
  });
});
