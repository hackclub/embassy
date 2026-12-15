import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { JournalEntryView } from "./journal-entries";

let projectFound = true;
let submissions: {
  status: string;
  createdAt: Date;
  creditsAwarded: number | null;
}[] = [];
let entries: Record<string, unknown>[] = [];

mock.module("@/lib/prisma", () => ({
  prisma: {
    project: { findFirst: async () => (projectFound ? { id: "p1" } : null) },
    submission: { findMany: async () => submissions },
    journalEntry: { findMany: async () => entries },
  },
}));

const { listProjectJournal } = await import("./journal-entries");

const row = (overrides: Record<string, unknown> = {}) => ({
  id: "e1",
  userId: "u1",
  title: "T",
  content: "C",
  entryDate: new Date("2026-12-01"),
  createdAt: new Date("2026-12-01"),
  imageUrls: [],
  unrecordedSeconds: 600,
  lapses: [{ lapseTimelapseId: "l1", name: "clip", durationSeconds: 1800 }],
  ...overrides,
});

beforeEach(() => {
  projectFound = true;
  submissions = [];
  entries = [row()];
});

describe("listProjectJournal", () => {
  it("returns nothing for non-members", async () => {
    projectFound = false;
    expect(await listProjectJournal("p1", "u9")).toEqual([]);
  });

  it("sums clips and unrecorded time and marks own entries editable", async () => {
    const [entry] = (await listProjectJournal("p1", "u1")) as [
      JournalEntryView,
    ];
    expect(entry.entrySeconds).toBe(2400);
    expect(entry.lapses).toEqual([
      { id: "l1", name: "clip", durationSeconds: 1800 },
    ]);
    expect(entry.editable).toBe(true);
  });

  it("doesn't let a collaborator edit someone else's entry", async () => {
    const [entry] = (await listProjectJournal("p1", "u2")) as [
      JournalEntryView,
    ];
    expect(entry.mine).toBe(false);
    expect(entry.editable).toBe(false);
  });

  it("locks everything while under review", async () => {
    submissions = [
      {
        status: "SUBMITTED",
        createdAt: new Date("2026-12-05"),
        creditsAwarded: null,
      },
    ];
    const [entry] = (await listProjectJournal("p1", "u1")) as [
      JournalEntryView,
    ];
    expect(entry.editable).toBe(false);
  });

  it("locks entries before the last shipped submission", async () => {
    submissions = [
      {
        status: "ACCEPTED",
        createdAt: new Date("2026-12-05"),
        creditsAwarded: 3,
      },
    ];
    const [entry] = (await listProjectJournal("p1", "u1")) as [
      JournalEntryView,
    ];
    expect(entry.editable).toBe(false);
  });
});
