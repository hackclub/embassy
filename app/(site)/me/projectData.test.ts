import { describe, expect, test } from "bun:test";
import { toProjectCardData, type ProjectRow } from "./projectData";

function entry(capturedSeconds: number | null) {
  return {
    id: `e_${capturedSeconds}`,
    title: "t",
    content: "c",
    entryDate: new Date("2026-10-11T00:00:00Z"),
    capturedSeconds,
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

describe("journaled hours", () => {
  test("unsubmitted projects show the sum of what journals captured", () => {
    const data = toProjectCardData(
      row({ journalEntries: [entry(3600), entry(1800), entry(null)] }),
    );
    expect(data.hackatimeHours).toBe(1.5);
  });

  test("no captured seconds means no hours at all", () => {
    expect(toProjectCardData(row()).hackatimeHours).toBeNull();
    expect(toProjectCardData(row({ journalEntries: [entry(null)] })).hackatimeHours).toBeNull();
    expect(toProjectCardData(row({ journalEntries: [entry(0)] })).hackatimeHours).toBeNull();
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

  test("later journaling does not rewrite a submitted record", () => {
    const data = toProjectCardData(
      row({
        journalEntries: [entry(7200), entry(7200)],
        submissions: [
          {
            status: "SUBMITTED",
            reviewReason: null,
            hackatimeHours: 2,
            ariSendError: null,
            creditsAwarded: null,
            ariDecision: null,
            unifiedError: null,
          },
        ],
      }),
    );
    expect(data.hackatimeHours).toBe(2);
  });

  test("the journaled sum rounds to two decimals like the submit path", () => {
    expect(
      toProjectCardData(row({ journalEntries: [entry(1234)] })).hackatimeHours,
    ).toBe(0.34);
  });
});
