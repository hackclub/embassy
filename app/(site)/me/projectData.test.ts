import { describe, expect, test } from "bun:test";
import { toProjectCardData, type ProjectRow } from "./projectData";

function entry(capturedSeconds: number | null) {
  return {
    id: `e_${capturedSeconds}`,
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
