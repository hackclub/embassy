import { beforeEach, describe, expect, it, mock } from "bun:test";

const actor = mock(async () => ({ id: "u1", role: "PARTICIPANT" }));
const realOrg = await import("@/lib/org");
mock.module("@/lib/org", () => ({ ...realOrg, getCurrentUserWithRole: actor }));
mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
}));

const attach = mock<(input: unknown) => Promise<unknown>>(async () => ({
  ok: true,
  clipSeconds: 0,
  totalSeconds: 0,
}));
mock.module("@/lib/journal-lapse", () => ({ attachLapsesToEntry: attach }));

let projectFound: boolean;
let projectTrack: string;
let submissionStatuses: string[];
let entryRow: { id: string; projectId: string; createdAt: Date } | null;
const created = mock<(args: unknown) => Promise<{ id: string }>>(async () => ({
  id: "e1",
}));
const updated = mock<(args: unknown) => Promise<unknown>>(async () => ({}));
const deleted = mock<(args: unknown) => Promise<unknown>>(async () => ({}));
const deletedMany = mock<(args: unknown) => Promise<unknown>>(async () => ({
  count: 1,
}));
const projectLookup = mock<(args: unknown) => Promise<{ id: string } | null>>(
  async () => (projectFound ? { id: "p1", track: projectTrack } : null),
);

let onLock = () => {};
const realAccounting = await import("@/lib/submission-accounting");
mock.module("@/lib/submission-accounting", () => ({
  ...realAccounting,
  lockSubmissionUser: async () => onLock(),
}));
const db = {
    project: { findFirst: projectLookup },
    submission: {
      findMany: async () =>
        submissionStatuses.map((status) => ({
          status,
          createdAt: new Date("2026-01-01"),
          creditsAwarded: null,
        })),
    },
    journalEntry: {
      create: created,
      update: updated,
      delete: deleted,
      deleteMany: deletedMany,
      findFirst: async () => entryRow,
    },
  $transaction: async (run: (tx: unknown) => unknown) => run(db),
};
mock.module("@/lib/prisma", () => ({ prisma: db }));

const { createJournalEntry, updateJournalEntry, deleteJournalEntry } =
  await import("./journal");

const validInput = {
  projectId: "p1",
  title: "Soldered the board",
  content: "Finished the power rail.",
  entryDate: "2026-12-01",
  imageUrls: [],
  unrecordedSeconds: 600,
  timelapseIds: ["t1"],
};

beforeEach(() => {
  projectFound = true;
  projectTrack = "hardware";
  submissionStatuses = [];
  onLock = () => {};
  entryRow = { id: "e1", projectId: "p1", createdAt: new Date("2026-12-02") };
  for (const fn of [
    attach,
    created,
    updated,
    deleted,
    deletedMany,
    projectLookup,
  ])
    fn.mockClear();
  attach.mockImplementation(async () => ({
    ok: true,
    clipSeconds: 60,
    totalSeconds: 660,
  }));
});

describe("createJournalEntry", () => {
  it("refuses a project the maker doesn't belong to", async () => {
    projectFound = false;
    const result = await createJournalEntry(validInput);
    expect(result.error).toBe("Project not found.");
    expect(created).not.toHaveBeenCalled();
  });

  it("refuses a software project", async () => {
    projectTrack = "software";
    const result = await createJournalEntry(validInput);
    expect(result.error).toBe(
      "Journal entries are only for hardware projects.",
    );
    expect(created).not.toHaveBeenCalled();
  });

  it("is locked while the project is under review", async () => {
    submissionStatuses = ["SUBMITTED"];
    const result = await createJournalEntry(validInput);
    expect(result.error).toContain("under review");
    expect(created).not.toHaveBeenCalled();
  });

  it("creates the entry and attaches lapses", async () => {
    const result = await createJournalEntry(validInput);
    expect(result).toEqual({ ok: "Entry added.", entryId: "e1" });
    expect(attach).toHaveBeenCalledWith({
      userId: "u1",
      entryId: "e1",
      timelapseIds: ["t1"],
      unrecordedSeconds: 600,
    });
  });

  it("rolls the entry back when attaching fails", async () => {
    attach.mockImplementation(async () => ({ ok: false, error: "nope" }));
    const result = await createJournalEntry(validInput);
    expect(result.error).toBe("nope");
    expect(deletedMany).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid input before touching the database", async () => {
    const result = await createJournalEntry({
      ...validInput,
      title: " ",
      timelapseIds: [],
    });
    expect(result.error).toBeTruthy();
    expect(projectLookup).not.toHaveBeenCalled();
  });

  it("rejects more than ten timelapses", async () => {
    const ids = Array.from({ length: 11 }, (_, index) => `t${index}`);
    const result = await createJournalEntry({
      ...validInput,
      timelapseIds: ids,
    });
    expect(result.error).toBeTruthy();
    expect(created).not.toHaveBeenCalled();
  });
});

describe("updateJournalEntry", () => {
  const input = { ...validInput, entryId: "e1" };

  it("refuses another maker's entry", async () => {
    entryRow = null;
    const result = await updateJournalEntry(input);
    expect(result.error).toBe("Entry not found.");
    expect(attach).not.toHaveBeenCalled();
  });

  it("is locked while under review", async () => {
    submissionStatuses = ["FRAUD_REVIEW"];
    const result = await updateJournalEntry(input);
    expect(result.error).toContain("under review");
    expect(updated).not.toHaveBeenCalled();
  });

  it("updates fields after attaching", async () => {
    const result = await updateJournalEntry(input);
    expect(result.ok).toBe("Entry saved.");
    expect(attach).toHaveBeenCalledTimes(1);
    expect(updated).toHaveBeenCalledTimes(1);
  });

  it("leaves the entry alone when attaching fails", async () => {
    attach.mockImplementation(async () => ({ ok: false, error: "taken" }));
    const result = await updateJournalEntry(input);
    expect(result.error).toBe("taken");
    expect(updated).not.toHaveBeenCalled();
  });

  it("locks entries that were part of an earlier ship", async () => {
    submissionStatuses = ["ACCEPTED"];
    entryRow = { id: "e1", projectId: "p1", createdAt: new Date("2025-12-01") };
    const result = await updateJournalEntry(input);
    expect(result.error).toContain("already part of a submission");
  });
});

describe("deleteJournalEntry", () => {
  it("deletes an editable entry", async () => {
    const result = await deleteJournalEntry("e1");
    expect(result.ok).toBe("Entry deleted.");
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it("is locked while under review", async () => {
    submissionStatuses = ["SUBMITTED"];
    const result = await deleteJournalEntry("e1");
    expect(result.error).toContain("under review");
    expect(deleted).not.toHaveBeenCalled();
  });

  it("refuses another maker's entry", async () => {
    entryRow = null;
    const result = await deleteJournalEntry("e1");
    expect(result.error).toBe("Entry not found.");
    expect(deleted).not.toHaveBeenCalled();
  });
});

describe("a ship landing between the check and the write", () => {
  beforeEach(() => {
    onLock = () => {
      submissionStatuses = ["SUBMITTED"];
    };
  });

  it("stops a new entry", async () => {
    expect((await createJournalEntry(validInput)).error).toContain("under review");
    expect(created).not.toHaveBeenCalled();
  });
  it("stops an edit and a delete", async () => {
    const edited = await updateJournalEntry({ ...validInput, entryId: "e1" });
    expect(edited.error).toContain("under review");
    submissionStatuses = [];
    expect((await deleteJournalEntry("e1")).error).toContain("under review");
    expect(updated).not.toHaveBeenCalled();
    expect(deleted).not.toHaveBeenCalled();
  });
});

describe("expired session", () => {
  it("answers with a message instead of redirecting", async () => {
    actor.mockImplementationOnce(async () => null as never);
    expect(await createJournalEntry(validInput)).toEqual({
      error: "You're signed out. Sign in and save again.",
    });
    actor.mockImplementationOnce(async () => null as never);
    expect(await updateJournalEntry({ ...validInput, entryId: "e1" })).toEqual({
      error: "You're signed out. Sign in and save again.",
    });
    actor.mockImplementationOnce(async () => null as never);
    expect(await deleteJournalEntry("e1")).toEqual({
      error: "You're signed out. Sign in and delete again.",
    });
    expect(created).not.toHaveBeenCalled();
    expect(updated).not.toHaveBeenCalled();
    expect(deleted).not.toHaveBeenCalled();
  });
});
