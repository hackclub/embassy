import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { buildUnifiedFields, type UnifiedFinalInput } from "./unified";

const imageBase = "https://img.example.test";
const savedImageBase = process.env.R2_PUBLIC_URL;
beforeEach(() => {
  process.env.R2_PUBLIC_URL = imageBase;
});
afterEach(() => {
  if (savedImageBase === undefined) delete process.env.R2_PUBLIC_URL;
  else process.env.R2_PUBLIC_URL = savedImageBase;
});

const base: UnifiedFinalInput = {
  ageOverrideJustification: null,
  email: "heidi@example.test",
  firstName: "Heidi",
  lastName: "Trashworth",
  birthdate: new Date("2010-06-15T00:00:00Z"),
  verificationStatus: "verified",
  addressLine1: "15 Falls Road",
  addressLine2: null,
  addressCity: "Shelburne",
  addressState: "VT",
  addressPostal: "05482",
  addressCountry: "US",
  codeUrl: "https://github.com/hackclub/demo",
  playableUrl: "https://demo.example.test",
  journalUrl: "https://github.com/hackclub/demo/blob/main/journal.md",
  journalHours: 1,
  screenshotUrl: `${imageBase}/thumbnails/heidi/0123456789abcdef0123456789abcdef.webp`,
  description: "A demo project.",
  githubUsername: "heidi",
  discoverySource: "slack",
  discoveryDetail: null,
  hackatimeUid: "12345",
  hackatimeProjects: ["demo"],
  hackatimeRanges: {
    ok: true,
    ranges: new Map([["demo", { first: "2026-07-20T09:00:00Z", last: "2026-07-22T23:59:00Z" }]]),
  },
  reviewerHackatimeProjects: null,
  technicalFeatures: "Raytracer written from scratch in C++ with a BVH.",
  claimedHours: 6,
  approvedHours: 4,
  deflationReason: "Fraud Squad: cut 1h, idle time\nT2: cut 1h, README edits",
  doubleDipYsws: null,
  doubleDipMatchedOn: null,
  yswsEligible: true,
  hoursReasoning: "6h to 4h",
  additionalJustification: "no Lapse used",
  hoursJustification: "T2: journal matches commits\nT3: agreed",
  duplicateJustification: "Same repo as the maker's earlier jam entry, new work only.",
  ageJustification: "Maker turned 19 during review; HCA data is final.",
  lapseLinks: "https://lapse.hackclub.com/timelapse/aaa\nhttps://lapse.hackclub.com/timelapse/bbb",
  fraudReview: {
    outcome: "passed",
    trustScore: 8,
    note: "heartbeats look organic",
    creditedHours: 5,
    claimedHours: 6,
  },
  teammates: [],
};

function built(input: UnifiedFinalInput) {
  const result = buildUnifiedFields(input);
  if (!result.ok) throw new Error(result.error);
  return result.fields;
}

describe("thesis fields in the Unified record", () => {
  it("puts every component inside the override justification", () => {
    const override = String(built({ ...base, birthdate: new Date("2000-01-01T00:00:00Z") })[
      "Optional - Override Hours Spent Justification"
    ]);
    for (const heading of [
      "[HOURS]",
      "[SPECIFIC TECHNICAL FEATURES]",
      "[HOURS JUSTIFICATION]",
      "[DEFLATION JUSTIFICATION]",
      "[FRAUD REVIEW]",
      "[LAPSE LINKS]",
      "[ALTERNATE TRACKING METHOD]",
      "[DUPLICATE JUSTIFICATION]",
      "[AGE JUSTIFICATION]",
      "[HOURS REASONING]",
      "[ADDITIONAL JUSTIFICATION]",
    ]) {
      expect(override).toContain(heading);
    }
    expect(override).toContain("T3: agreed");
    expect(override).toContain("Fraud Squad: cut 1h, idle time\nT2: cut 1h, README edits");
    expect(override).toContain("Trust score: 8/10.");
    expect(override).toContain("Hours credited after the fraud review: 5 of 6 claimed.");
    expect(override).toContain("Note: heartbeats look organic");
    expect(override).toContain("https://lapse.hackclub.com/timelapse/bbb");
    expect(override).toContain("Same repo as the maker's earlier jam entry");
    expect(override).toContain("Maker turned 19");
    expect(override).not.toContain("Ari automatically credited");
  });

  it("fills the separate columns", () => {
    const fields = built({ ...base, birthdate: new Date("2000-01-01T00:00:00Z") });
    expect(fields["Justification - Additional Justification"]).toBe(
      "T2: journal matches commits\nT3: agreed",
    );
    expect(fields["Justification - Lapse Links, comma-separated"]).toBe(
      "https://lapse.hackclub.com/timelapse/aaa, https://lapse.hackclub.com/timelapse/bbb",
    );
    expect(fields["Optional - Override Duplicate Justification"]).toBe(
      "Same repo as the maker's earlier jam entry, new work only.",
    );
    expect(fields["Optional - Override Age Justification"]).toBe(
      "Maker turned 19 during review; HCA data is final.",
    );
    expect(fields["Justification - Deflation Justification"]).toBe(base.deflationReason);
  });

  it("joins the thesis duplicate text with the automatic duplicate reasons", () => {
    const fields = built({
      ...base,
      reshipBaselineHours: 2,
      earlierRecordIds: ["recOld"],
    });
    const text = String(fields["Optional - Override Duplicate Justification"]);
    expect(text).toContain("Update to earlier work");
    expect(text.endsWith("new work only.")).toBe(true);
  });

  it("an over-18 maker no longer blocks when thesis sent an age justification", () => {
    const result = buildUnifiedFields({ ...base, birthdate: new Date("2000-01-01T00:00:00Z") });
    expect(result.ok).toBe(true);
  });

  it("an over-18 maker still blocks with neither thesis nor airtable text", () => {
    const result = buildUnifiedFields({
      ...base,
      birthdate: new Date("2000-01-01T00:00:00Z"),
      ageJustification: null,
    });
    expect(result.ok).toBe(false);
  });

  it("a thesis duplicate justification satisfies the double dip check", () => {
    const result = buildUnifiedFields({
      ...base,
      doubleDipYsws: "Another YSWS",
      doubleDipMatchedOn: "code_url",
    });
    expect(result.ok).toBe(true);
    expect(
      buildUnifiedFields({
        ...base,
        doubleDipYsws: "Another YSWS",
        doubleDipMatchedOn: "code_url",
        duplicateJustification: null,
      }).ok,
    ).toBe(false);
  });

  it("omits the new sections and columns when thesis sent nothing", () => {
    const fields = built({
      ...base,
      hoursJustification: null,
      duplicateJustification: null,
      ageJustification: null,
      lapseLinks: null,
      fraudReview: null,
    });
    const override = String(fields["Optional - Override Hours Spent Justification"]);
    for (const heading of [
      "[HOURS JUSTIFICATION]",
      "[FRAUD REVIEW]",
      "[LAPSE LINKS]",
      "[DUPLICATE JUSTIFICATION]",
      "[AGE JUSTIFICATION]",
    ]) {
      expect(override).not.toContain(heading);
    }
    for (const column of [
      "Justification - Additional Justification",
      "Justification - Lapse Links, comma-separated",
      "Optional - Override Duplicate Justification",
      "Optional - Override Age Justification",
    ]) {
      expect(Object.keys(fields)).not.toContain(column);
    }
  });
});
