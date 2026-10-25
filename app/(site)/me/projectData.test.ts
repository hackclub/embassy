import { describe, expect, mock, test } from "bun:test";
import {
  attachHackatimeHours,
  attachSlackNames,
  toProjectCardData,
  type ProjectRow,
} from "./projectData";

const slackNames = mock(async (slackId: string) => {
  const names: Record<string, string> = {
    U1: "alice_dev",
  };
  return names[slackId] ?? null;
});

mock.module("@/lib/slack-avatar", () => ({
  fetchSlackDisplayName: slackNames,
}));

mock.module("@/lib/hackatime", () => ({
  getLinkedAccount: async () => ({ accessToken: "t", hackatimeUid: "h" }),
  readTrackedTime: async (_token: string, names: string[]) => ({
    kind: "ok" as const,
    seconds: new Map(
      names.map((n) => [n, names.includes("kyoumi") ? 10_800 : 0]),
    ),
    missing: [],
    archived: [],
  }),
}));

function entry(capturedSeconds: number | null, userId = "u1") {
  return {
    id: `e_${capturedSeconds}_${userId}`,
    userId,
    title: "t",
    content: "c",
    entryDate: new Date("2026-10-11T00:00:00Z"),
    capturedSeconds,
    imageUrls: [],
  };
}

function row(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    id: "p1",
    title: "Project",
    description: null,
    githubUrl: null,
    demoUrl: null,
    hackatimeProjects: ["kyoumi"],
    aiDeclaration: null,
    thumbnailUrl: null,
    track: "software",
    unclaimedSeconds: 0,
    journalEntries: [],
    submissions: [],
    ...overrides,
  };
}

describe("card hours before the Hackatime sync", () => {
  test("unsubmitted projects wait for the live read", () => {
    const data = toProjectCardData(
      row({ journalEntries: [entry(3600), entry(1800), entry(null)] }),
    );
    expect(data.hackatimeHours).toBeNull();
  });

  test("journal claims never stand in for live tracked time", () => {
    const data = toProjectCardData(
      row({ journalEntries: [entry(3600)], unclaimedSeconds: 1800 }),
    );
    expect(data.hackatimeHours).toBeNull();
  });

  test("a project with no Hackatime link has no hours to report", () => {
    const data = toProjectCardData(row({ hackatimeProjects: [] }));
    expect(data.hackatimeHours).toBeNull();
  });

  test("a submitted project keeps the value recorded at submit time", () => {
    const data = toProjectCardData(
      row({
        journalEntries: [entry(7200)],
        submissions: [
          {
            status: "SUBMITTED",
            reviewReason: null,
            hackatimeHours: 3,
            ariSendError: null,
            creditsAwarded: null,
            ariDecision: null,
            unifiedError: null,
          },
        ],
      }),
    );
    expect(data.hackatimeHours).toBe(3);
  });

  test("an accepted project also keeps its snapshot", () => {
    const data = toProjectCardData(
      row({
        submissions: [
          {
            status: "ACCEPTED",
            reviewReason: null,
            hackatimeHours: 2,
            ariSendError: null,
            creditsAwarded: 20,
            ariDecision: "approved",
            unifiedError: null,
          },
        ],
      }),
    );
    expect(data.hackatimeHours).toBe(2);
  });

  test("a draft submission does not snapshot unshipped hours", () => {
    const data = toProjectCardData(
      row({
        submissions: [
          {
            status: "DRAFT",
            reviewReason: null,
            hackatimeHours: 3,
            ariSendError: null,
            creditsAwarded: null,
            ariDecision: null,
            unifiedError: null,
          },
        ],
      }),
    );
    expect(data.hackatimeHours).toBeNull();
  });
});

describe("per-member Hackatime hours", () => {
  test("a collaborator card reads their own claims, not the project array", () => {
    const data = toProjectCardData(
      row({
        hackatimeProjects: ["owners-project"],
        hackatimeClaims: [{ name: "my-project" }, { name: "my-project" }],
      }),
      "u2",
    );
    expect(data.hackatimeProjects).toEqual(["my-project"]);
  });

  test("an owner without claims falls back to the project array", () => {
    const data = toProjectCardData(
      row({ hackatimeProjects: ["legacy-project"] }),
      "u1",
    );
    expect(data.hackatimeProjects).toEqual(["legacy-project"]);
  });
});

describe("team tracked hours", () => {
  const memberRow = (userId: string) => ({
    id: `m_${userId}`,
    userId,
    role: userId === "u1" ? "OWNER" : "COLLABORATOR",
    user: { name: "P", displayName: "p", slackId: null },
  });

  test("per-member hours are each member's own claimed seconds", () => {
    const data = toProjectCardData(
      row({
        members: [memberRow("u1"), memberRow("u2")],
        journalEntries: [entry(3600, "u1"), entry(900, "u2")],
      }),
      "u1",
    );
    expect(data.members?.[0]?.hours).toBe(1);
    expect(data.members?.[1]?.hours).toBe(0.25);
    expect(data.viewerHours).toBe(1);
    expect(data.teamHours).toBe(1.25);
  });

  test("live tracked hours override the viewer's journal-derived hours", async () => {
    const data = toProjectCardData(
      row({
        members: [memberRow("u1"), memberRow("u2")],
        journalEntries: [entry(0, "u1")],
      }),
      "u1",
    );
    const [card] = await attachHackatimeHours([data], "u1");
    if (!card) throw new Error("expected a card");
    expect(card.viewerHours).toBe(3);
    expect(card.members?.[0]?.hours).toBe(3);
    expect(card.teamHours).toBe(3);
  });

  test("a member without entries shows zero and still counts in the total", () => {
    const data = toProjectCardData(
      row({
        members: [memberRow("u1"), memberRow("u2"), memberRow("u3")],
        journalEntries: [entry(3600, "u1")],
      }),
      "u1",
    );
    expect(data.members?.[1]?.hours).toBeNull();
    expect(data.teamHours).toBe(1);
  });
});

describe("team member names", () => {
  const memberRow = (
    overrides: Partial<NonNullable<ProjectRow["members"]>[number]> = {},
  ) => ({
    id: "m1",
    userId: "u1",
    role: "COLLABORATOR",
    user: { name: "Jane Doe", displayName: "jane", slackId: "U1" },
    ...overrides,
  });

  test("card data never carries the HCA name", () => {
    const data = toProjectCardData(row({ members: [memberRow()] }), "u1");
    const member = data.members?.[0];
    if (!member) throw new Error("expected a member");
    expect(member.displayName).toBe("a member");
    expect(member.slackId).toBe("U1");
  });

  test("attachSlackNames swaps in the slack display name", async () => {
    const data = toProjectCardData(row({ members: [memberRow()] }));
    const [named] = await attachSlackNames([data]);
    if (!named) throw new Error("expected a card");
    expect(named.members?.[0]?.displayName).toBe("alice_dev");
  });

  test("members without a fetchable slack name stay anonymous", async () => {
    slackNames.mock.calls.length = 0;
    const data = toProjectCardData(
      row({
        members: [
          memberRow({
            user: { name: "John Smith", displayName: "john", slackId: null },
          }),
        ],
      }),
    );
    const [named] = await attachSlackNames([data]);
    if (!named) throw new Error("expected a card");
    expect(named.members?.[0]?.displayName).toBe("a member");
    expect(slackNames.mock.calls.length).toBe(0);
  });
});
