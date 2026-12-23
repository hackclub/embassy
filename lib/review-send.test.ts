import { beforeEach, describe, expect, mock, test } from "bun:test";

type Call = { platform: string; op: string };
const calls: Call[] = [];
const sent: Record<string, unknown>[] = [];

const row = {
  id: "s1",
  userId: "maker",
  projectId: "proj-1",
  title: "Fixture",
  description: "Fixture",
  noteForReviewer: null,
  hackatimeHours: 2,
  status: "SUBMITTED",
  creditsAwarded: null as number | null,
  hackatimeSourceUid: "original-uid",
  hackatimeSourceProjects: ["original-project"],
  hackatimeSourceStartDate: "2026-09-01",
  createdAt: new Date("2026-09-20T00:00:00Z"),
  ariSubmissionId: null as string | null,
  reviewPlatform: null as string | null,
  reviewSequence: null as number | null,
  ariPhase: null as string | null,
  ariDecision: null as string | null,
  ariSendError: null as string | null,
  user: {
    email: "maker@example.test",
    displayName: "Maker",
    slackId: "U_TEST",
    hackatimeUid: "new-uid",
  },
  project: {
    title: "Renamed",
    description: "Changed",
    githubUrl: "https://example.test/code",
    demoUrl: "https://example.test/demo",
    thumbnailUrl: "https://example.test/image",
    hackatimeProjects: ["renamed-project"],
    aiDeclaration: null,
    flaggedAt: null,
    flaggedReason: null,
    journalEntries: [] as Array<Record<string, unknown>>,
  },
};

let ships: Array<Record<string, unknown>> = [];
const db = {
  journalEntry: {
    findMany: async () => [
      { createdAt: new Date("2026-09-15T00:00:00Z"), updatedAt: new Date("2026-09-15T00:00:00Z"), unrecordedSeconds: 9000, lapses: [] },
    ],
  },
  project: { findUnique: async () => ({ githubUrl: null }) },
  submission: {
    findMany: async ({ where }: { where: { teamLeadSubmissionId?: string } }) =>
      where.teamLeadSubmissionId ? [] : ships,
    findUnique: async () => structuredClone(row),
    updateMany: async ({
      where,
      data,
    }: {
      where: { status?: string };
      data: Partial<typeof row>;
    }) => {
      if (where.status && where.status !== row.status) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  },
};

class AriApiError extends Error {
  code?: string;
}

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/repoConflict", () => ({
  findRepoConflictMessage: async () => null,
}));
mock.module("@hackclub/ari", () => ({
  AriApiError,
  Ari: class {
    ships: Record<string, unknown>;
    constructor(options: { baseUrl?: string }) {
      const platform = options.baseUrl ? "thesis" : "ari";
      this.ships = {
        create: async (payload: Record<string, unknown>) => {
          sent.push(payload);
          calls.push({ platform, op: "create" });
          return {
            id: platform === "thesis" ? "TH-1" : "ari-1",
            status: "accepted",
          };
        },
        withdraw: async () => {
          calls.push({ platform, op: "withdraw" });
          return { status: "withdrawn", id: "old" };
        },
        status: async () => ({
          id: platform === "thesis" ? "TH-1" : "ari-1",
          external_id: "s1",
          version: 1,
          phase: "review",
          decision: null,
        }),
      };
    }
  },
}));

const isolatedModule = "./review?isolated=send";
const { sendSubmissionToReview } = (await import(
  isolatedModule
)) as typeof import("./review");

function configure(thesis: boolean, ari: boolean): void {
  process.env.FEATURE_THESIS = thesis ? "true" : "false";
  process.env.THESIS_URL = "https://thesis.example.test";
  process.env.THESIS_PROGRAM_ID = "thesis-program";
  process.env.THESIS_SIGNING_SECRET = "thesis-signing";
  process.env.THESIS_WEBHOOK_SECRET = "thesis-webhook";
  process.env.FEATURE_ARI = ari ? "true" : "false";
  process.env.ARI_PROGRAM_ID = "ari-program";
  process.env.ARI_SIGNING_SECRET = "ari-signing";
  process.env.ARI_WEBHOOK_SECRET = "ari-webhook";
}

beforeEach(() => {
  calls.length = 0;
  sent.length = 0;
  Object.assign(row, {
    status: "SUBMITTED",
    creditsAwarded: null,
    ariSubmissionId: null,
    reviewPlatform: null,
    reviewSequence: 4,
    ariPhase: null,
    ariDecision: null,
    ariSendError: null,
  });
});

test("a new ship goes to thesis only when thesis is configured, and is stamped with it", async () => {
  configure(true, true);
  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(true);
  expect(calls).toEqual([{ platform: "thesis", op: "create" }]);
  expect(row.reviewPlatform).toBe("thesis");
  expect(row.ariSubmissionId).toBe("TH-1");
  expect(row.reviewSequence).toBeNull();
});

test("ari is used only while thesis is off", async () => {
  configure(false, true);
  expect((await sendSubmissionToReview("s1")).ok).toBe(true);
  expect(calls).toEqual([{ platform: "ari", op: "create" }]);
  expect(row.reviewPlatform).toBe("ari");
});

test("nothing is sent when neither platform is configured", async () => {
  configure(false, false);
  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(false);
  expect(calls).toEqual([]);
});

test("an open ship still in ari is withdrawn there and restarted in thesis", async () => {
  configure(true, true);
  Object.assign(row, {
    ariSubmissionId: "ari-9",
    reviewPlatform: null,
    ariPhase: "review",
  });
  const result = await sendSubmissionToReview("s1");
  expect(result.ok).toBe(true);
  expect(calls).toEqual([
    { platform: "ari", op: "withdraw" },
    { platform: "thesis", op: "create" },
  ]);
  expect(row.reviewPlatform).toBe("thesis");
  expect(row.ariSubmissionId).toBe("TH-1");
});

test("a reship and its resend carry the submitted links and only the new journal", async () => {
  configure(true, true);
  const entry = (id: string, createdAt: string) => ({
    id,
    userId: "maker",
    projectId: "proj-1",
    title: id,
    content: "worked",
    entryDate: new Date(createdAt),
    createdAt: new Date(createdAt),
    unrecordedSeconds: 3600,
    lapses: [],
  });
  const before = structuredClone(row);
  const firstShip = {
    id: "first",
    status: "ACCEPTED",
    creditsAwarded: 1,
    createdAt: new Date("2026-09-10T00:00:00Z"),
    reshipBaselineHours: null,
    countedShipIds: [],
    ariApprovedHours: 6,
    hackatimeHours: null,
    hackatimeSourceUid: null,
    hackatimeSourceProjects: [],
  };
  ships = [firstShip, { ...firstShip, ...row, reshipBaselineHours: 6, countedShipIds: ["first"] }];
  Object.assign(row, {
    reshipBaselineHours: 6,
    hackatimeWaived: true,
    hackatimeHours: null,
    measuredJournalSeconds: 9000,
    shippedDemoUrl: "https://example.test/new",
    shippedThumbnailUrl: "https://example.test/new.png",
  });
  row.project.journalEntries = [
    entry("old", "2026-09-05T00:00:00Z"),
    entry("new", "2026-09-15T00:00:00Z"),
    entry("later", "2026-09-25T00:00:00Z"),
    { ...entry("mate", "2026-09-05T00:00:00Z"), userId: "mate" },
  ];
  try {
    expect((await sendSubmissionToReview("s1")).ok).toBe(true);
    expect((await sendSubmissionToReview("s1")).ok).toBe(true);
    expect(sent).toHaveLength(2);
    for (const payload of sent) {
      expect(payload.demo_url).toBe("https://example.test/new");
      expect(payload.thumbnail_url).toBe("https://example.test/new.png");
      const journals = payload.journals as { text: string }[];
      expect(journals.map((journal) => journal.text)).toEqual(["new\n\nworked"]);
      const meta = payload.meta as { reship_note: string; journals_note: string };
      expect(meta.reship_note).toContain("2.5h tracked");
      expect(meta.journals_note).toContain("other_user=1");
    }
  } finally {
    ships = [];
    Object.assign(row, before, {
      reshipBaselineHours: null,
      hackatimeWaived: false,
      shippedDemoUrl: null,
      shippedThumbnailUrl: null,
    });
  }
});

test("a ship with every optional field stays inside the review platform's meta limits", async () => {
  configure(true, true);
  const before = structuredClone(row);
  const longName = `"🚀"${"a".repeat(115)}`;
  Object.assign(row, {
    reshipBaselineHours: 6,
    hackatimeWaived: true,
    measuredJournalSeconds: 9000,
    noteForReviewer: "note",
    hackatimeSourceProjects: Array.from({ length: 60 }, (_, index) => `${longName}${index}`),
  });
  Object.assign(row.project, {
    track: "hardware",
    aiDeclaration: "none",
    journalUrl: "https://github.com/example/game/blob/main/journal.md",
    _count: { members: 3 },
  });
  const entry = {
    id: "entry",
    userId: "maker",
    projectId: "proj-1",
    title: "entry",
    content: "worked",
    entryDate: new Date("2026-09-15T00:00:00Z"),
    createdAt: new Date("2026-09-15T00:00:00Z"),
    unrecordedSeconds: 3600,
    lapses: [],
  };
  row.project.journalEntries = [entry, { ...entry, id: "mate", userId: "mate" }];
  const first = {
    id: "first",
    status: "ACCEPTED",
    creditsAwarded: 1,
    createdAt: new Date("2026-09-10T00:00:00Z"),
    reshipBaselineHours: null,
    countedShipIds: [],
    ariApprovedHours: 6,
    hackatimeHours: null,
    hackatimeSourceUid: null,
    hackatimeSourceProjects: [],
  };
  ships = [first, { ...first, ...row, countedShipIds: ["first"] }];
  try {
    expect((await sendSubmissionToReview("s1")).ok).toBe(true);
    const meta = sent[0]!.meta as Record<string, unknown>;
    expect(Object.keys(meta)).toContain("hackatime_counted_from");
    expect(Object.keys(meta)).toContain("hours_note");
    expect(Object.keys(meta)).toContain("team_note");
    expect(Object.keys(meta).length).toBeLessThanOrEqual(24);
    for (const value of Object.values(meta)) expect(String(value).length).toBeLessThanOrEqual(2000);
  } finally {
    ships = [];
    for (const key of ["track", "journalUrl", "_count"]) {
      delete (row.project as Record<string, unknown>)[key];
    }
    Object.assign(row, before, {
      reshipBaselineHours: null,
      hackatimeWaived: false,
      measuredJournalSeconds: null,
      noteForReviewer: null,
    });
  }
});

test("a normal ship says nothing about start dates", async () => {
  configure(true, true);
  await sendSubmissionToReview("s1");
  expect(sent[0]!.meta).not.toHaveProperty("hackatime_counted_from");
});

describe("what a new ship tells the reviewer", () => {
  const ours = "This is a new ship of a project that was already approved.";
  const storedNote = "Added levels.\n\nAnd music.";

  async function sendWith(fields: Record<string, unknown>) {
    const before = structuredClone(row);
    Object.assign(row, fields);
    try {
      expect((await sendSubmissionToReview("s1")).ok).toBe(true);
      return sent.at(-1)! as { update_message?: string; is_update?: boolean; meta: object };
    } finally {
      Object.assign(row, before, { reshipBaselineHours: null });
    }
  }

  test("sends only our own sentence, and the maker's text stays in the note", async () => {
    configure(true, false);
    const plain = await sendWith({ reshipBaselineHours: 6 });
    expect(plain.update_message).toStartWith(ours);
    expect(plain.update_message).toEndWith("reject it if there is none.");
    const noted = await sendWith({ reshipBaselineHours: 6, noteForReviewer: storedNote });
    expect(noted.update_message).toBe(plain.update_message!);
    expect(noted.meta).toMatchObject({ note_for_reviewer: storedNote });
  });

  test("stays in when a ship already in review is sent again", async () => {
    configure(true, false);
    const payload = await sendWith({
      reshipBaselineHours: 6,
      ariSubmissionId: "TH-0",
      reviewPlatform: "thesis",
      ariPhase: "review",
    });
    expect(payload.update_message).toStartWith("Project details updated from Embassy");
    expect(payload.update_message).toContain(ours);
    expect(payload.update_message).toEndWith("reject it if there is none.");
  });

  test("a first ship is sent as before", async () => {
    configure(true, false);
    const noteForReviewer = "Maker's note: hello";
    const first = await sendWith({ noteForReviewer });
    expect(first).not.toHaveProperty("is_update");
    expect(first).not.toHaveProperty("update_message");
    const again = await sendWith({
      noteForReviewer,
      ariSubmissionId: "TH-0",
      reviewPlatform: "thesis",
      ariPhase: "review",
    });
    expect(again.is_update).toBe(true);
    expect(again.update_message).toBe(
      "Project details updated from Embassy: repository, demo and image links.",
    );
  });
});
