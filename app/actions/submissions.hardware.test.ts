import { beforeEach, describe, expect, it, mock } from "bun:test";

let projectRow: Record<string, unknown> | null = null;
let journalSeconds = 0;
let shippers: Record<string, unknown>[] = [];
const createdSubmissions: Record<string, unknown>[] = [];
const fetchJournal = mock(async () => ({ ok: true, markdown: "journal" }));

class FakeAccountingError extends Error {}

mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
}));
mock.module("next/navigation", () => ({
  redirect: () => {
    throw new Error("redirect");
  },
}));
mock.module("@/lib/active-user", () => ({
  getActiveUser: async () => ({ id: "u1" }),
}));
mock.module("@/lib/submissions-open", () => ({
  submissionsOpen: () => true,
  SUBMISSIONS_CLOSED_MESSAGE: "closed",
}));
mock.module("@/lib/rate-limit", () => ({
  rateLimitIdentifier: async () => ({ allowed: true }),
  RATE_LIMITS: { submit: {} },
}));
mock.module("@/lib/journal-lapse", () => ({
  hardwareJournalSeconds: async () => ({ seconds: journalSeconds, entries: 1 }),
}));
mock.module("@/lib/journal-fetch", () => ({ fetchJournal }));
mock.module("@/lib/journal-time", () => ({
  sweepUnclaimedSecondsInTx: async () => {},
}));
mock.module("@/lib/db-retry", () => ({
  isUniqueViolation: () => false,
  withDbRetry: (run: () => unknown) => run(),
}));
mock.module("@/lib/submission-accounting", () => ({
  assertSubmissionCanBeCreated: async () => {},
  lockSubmissionUser: async () => {},
  SubmissionAccountingError: FakeAccountingError,
}));
mock.module("@/lib/team-submission", () => ({
  assertShipperReady: async () => {},
  prepareShippers: async () => ({ shippers }),
  teammateAlreadyCovered: async () => false,
}));
mock.module("@/lib/review", () => ({
  sendSubmissionToReview: async () => ({ ok: true }),
}));
mock.module("@/lib/review-platform", () => ({ isReviewEnabled: () => false }));
mock.module("@/lib/shoutouts/enqueue", () => ({ enqueueShipShoutout: async () => {} }));
const realReship = await import("@/lib/reship");
mock.module("@/lib/reship", () => ({
  ...realReship,
  newSecondsSince: (seconds: number) => seconds,
  permanentlyRejectedMessage: "rejected",
  progressAttestationMissing: "attest",
  reshipBaselineHours: async () => null,
  shortOfReshipProgress: () => null,
  shipHours: () => 0,
}));
const realDoubleDip = await import("@/lib/double-dip");
mock.module("@/lib/double-dip", () => ({
  ...realDoubleDip,
  findDoubleDip: async () => [],
}));
mock.module("@/lib/repoConflict", () => ({
  findRepoConflictMessage: async () => null,
}));
mock.module("@/lib/sentry", () => ({ captureSubmissionError: () => {} }));
mock.module("@/lib/membership", () => ({
  isProjectOwner: async () => true,
  shipperHackatimeProjects: async () => [],
  assertRosterShippingReady: async () => {},
  ProjectMembershipError: class extends Error {},
  RosterMissingEvidenceError: class extends Error {},
  withRosterNames: async (error: unknown) => error,
}));

const transaction = {
  $queryRaw: async () => [],
  project: { findFirst: async () => projectRow },
  orgMember: { findFirst: async () => null },
  submission: {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `s${createdSubmissions.length + 1}`,
        projectId: "p1",
        ...data,
      };
      createdSubmissions.push(row);
      return row;
    },
  },
};
mock.module("@/lib/prisma", () => ({
  prisma: {
    submission: { count: async () => 0 },
    project: {
      findFirst: async () => projectRow,
      updateMany: async () => ({ count: 1 }),
      update: async () => ({}),
    },
    $transaction: async (run: (tx: typeof transaction) => unknown) =>
      run(transaction),
  },
}));

const { submitProjectAction } = await import("./submissions");

function baseProject(journalUrl: string | null) {
  return {
    id: "p1",
    title: "Robot arm",
    description: "an arm",
    githubUrl: "https://github.com/maker/arm",
    demoUrl: null,
    journalUrl,
    hackatimeProjects: [],
    thumbnailUrl: null,
    track: "hardware",
    permanentlyRejectedAt: null,
  };
}

function form(fields: Record<string, string> = {}) {
  const data = new FormData();
  data.set("projectId", "p1");
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  createdSubmissions.length = 0;
  fetchJournal.mockClear();
  journalSeconds = 0;
  shippers = [
    {
      userId: "u1",
      slackId: "S1",
      isSubmitter: true,
      hackatimeUid: null,
      sourceProjects: [],
      source: null,
      trackedSeconds: 0,
    },
  ];
});

describe("submitProjectAction for hardware", () => {
  it("submits new hardware with an Embassy journal, no journal url and no hours", async () => {
    projectRow = baseProject(null);
    journalSeconds = 3 * 3600;
    shippers = [
      { ...shippers[0], trackedSeconds: journalSeconds, timedByJournal: true },
    ];
    const result = await submitProjectAction(undefined, form());
    expect(result?.error).toBeUndefined();
    expect(result?.ok).toContain("Submitted");
    expect(fetchJournal).not.toHaveBeenCalled();
    expect(createdSubmissions).toHaveLength(1);
    expect(createdSubmissions[0]?.journalUrl).toBeUndefined();
    expect(createdSubmissions[0]?.journalMarkdown).toBeUndefined();
  });

  it("asks for a journal entry with a Lapse clip when there is none", async () => {
    projectRow = baseProject(null);
    const result = await submitProjectAction(undefined, form());
    expect(result?.error).toContain(
      "a journal entry with a Lapse timelapse attached",
    );
    expect(result?.error).not.toContain("how many hours");
  });

  it("keeps asking legacy journal projects for hours", async () => {
    projectRow = baseProject(
      "https://github.com/maker/arm/blob/main/journal.md",
    );
    const result = await submitProjectAction(undefined, form());
    expect(result?.error).toContain("Add how many hours you spent");
    expect(fetchJournal).not.toHaveBeenCalled();
  });

  it("still snapshots the legacy journal when hours are given", async () => {
    projectRow = baseProject(
      "https://github.com/maker/arm/blob/main/journal.md",
    );
    const result = await submitProjectAction(
      undefined,
      form({ journalHours: "6.5" }),
    );
    expect(result?.error).toBeUndefined();
    expect(fetchJournal).toHaveBeenCalledTimes(1);
    expect(createdSubmissions[0]?.journalHours).toBe(6.5);
  });
});
