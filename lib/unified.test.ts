import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  buildUnifiedFields,
  calculateAge,
  checkProjectUrl,
  checkCodeUrlPublic,
  checkScreenshotUpload,
  isBlank,
  type UnifiedFinalInput,
} from "./unified";

const IMAGE_BASE = "https://img.example.test";
const savedImageBase = process.env.R2_PUBLIC_URL;
beforeEach(() => {
  process.env.R2_PUBLIC_URL = IMAGE_BASE;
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
  journalUrl: null,
  screenshotUrl: `${IMAGE_BASE}/thumbnails/heidi/0123456789abcdef0123456789abcdef.webp`,
  description: "A demo project.",
  githubUsername: "heidi",
  discoverySource: "slack",
  discoveryDetail: null,
  hackatimeUid: "12345",
  hackatimeProjects: ["demo"],
  hackatimeRanges: {
    ok: true,
    ranges: new Map([
      ["demo", { first: "2026-07-20T09:00:00Z", last: "2026-07-22T23:59:00Z" }],
    ]),
  },
  reviewerHackatimeProjects: null,
  technicalFeatures:
    "Raytracer written from scratch in C++ with a BVH, a physically based " +
    "material model and an OpenGL preview window.",
  claimedHours: 4,
  approvedHours: 4,
  deflationReason: null,
  doubleDipYsws: null,
  doubleDipMatchedOn: null,
  yswsEligible: true,
  hoursReasoning: null,
  additionalJustification: null,
};

describe("buildUnifiedFields", () => {
  it("maps HCA identity and project into ops-table fields", () => {
    const r = buildUnifiedFields(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["First Name"]).toBe("Heidi");
    expect(r.fields["Email"]).toBe("heidi@example.test");
    expect(r.fields["Birthday"]).toBe("2010-06-15");
    expect(r.fields["Code URL"]).toBe("https://github.com/hackclub/demo");
    expect(r.fields["Justification - Submitter Hackatime ID"]).toBe("12345");
    expect(
      r.fields["Justification - Hackatime Project Name(s) + Date Range(s)"],
    ).toContain("demo");
    expect(r.fields["Automation - Submit to Unified YSWS"]).toBeUndefined();
  });

  it("fails closed on missing required fields without naming a record", () => {
    const r = buildUnifiedFields({ ...base, email: null, addressCity: null });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("Email");
    expect(r.error).toContain("City");
  });

  it("blocks unverified identity", () => {
    const r = buildUnifiedFields({ ...base, verificationStatus: "pending" });
    expect(r.ok).toBe(false);
  });

  it("blocks under-13 with no override path", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2020-01-01T00:00:00Z"),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("no override");
  });

  it("still forwards an 18-year-old applicant, whose record needs no override (only over-18 require it)", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2008-11-02T00:00:00Z"),
    });
    expect(r.ok).toBe(true);
  });

  it("still forwards an under-18 applicant, whose record needs no override", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2010-06-15T00:00:00Z"),
    });
    expect(r.ok).toBe(true);
  });

  it("opens once the age override justification exists", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2000-01-01T00:00:00Z"),
      ageOverrideJustification: "Applicant is 26 and a Hack Club gap year participant.",
    });
    expect(r.ok).toBe(true);
  });

  it("treats a whitespace-only age override as absent", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2000-01-01T00:00:00Z"),
      ageOverrideJustification: "   \n  ",
    });
    expect(r.ok).toBe(false);
  });

  it("ignores a missing age override for an under-18 applicant", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2010-06-15T00:00:00Z"),
      ageOverrideJustification: null,
    });
    expect(r.ok).toBe(true);
  });

  it("never writes the age override column into the record it builds", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2000-01-01T00:00:00Z"),
      ageOverrideJustification: "Applicant is 26.",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.fields)).not.toContain(
      "Optional - Override Age Justification",
    );
  });

  it("sends the reviewer's own technical assessment", () => {
    const r = buildUnifiedFields(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["Justification - Specific Technical Features"]).toBe(
      base.technicalFeatures,
    );
  });

  it("refuses when Ari sent no technical assessment, and names the column and the base", () => {
    for (const blank of [null, "", "   \n "]) {
      const r = buildUnifiedFields({ ...base, technicalFeatures: blank });
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.error).toContain("Justification - Specific Technical Features");
      expect(r.error).toContain("YSWS Project Submission");
      expect(r.error).toContain("Ari");
    }
  });

  it("does not reach for the project description when the assessment is missing", () => {
    const r = buildUnifiedFields({ ...base, technicalFeatures: null });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).not.toContain(base.description);
  });

  it("leaves an under-18 applicant who has an assessment unaffected", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2010-06-15T00:00:00Z"),
      ageOverrideJustification: null,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["Justification - Specific Technical Features"]).toBe(
      base.technicalFeatures,
    );
  });

  it("sends the approved hour count and a large-YSWS justification template", () => {
    const result = buildUnifiedFields(base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fields["Optional - Override Hours Spent"]).toBe(4);
    const justification = result.fields["Optional - Override Hours Spent Justification"];
    expect(justification).toContain(
      "[HACKATIME PROJECT NAME(S) AND DATE RANGE(S)]\ndemo 7/20/2026-7/22/2026",
    );
    expect(justification).toContain("[SUBMITTER HACKATIME ID]\n12345");
    expect(justification).toContain(
      `[SPECIFIC TECHNICAL FEATURES]\n${base.technicalFeatures}`,
    );
    expect(justification).not.toContain("[ALTERNATE TRACKING METHOD]");
    expect(result.fields["Justification - Alternate Tracking Method"]).toBeUndefined();
    expect(justification).toContain("[HOURS]\nHackatime tracked 4 hours; 4 hours approved.");
  });

  it("states tracked, reported and approved hours for every time source", () => {
    const hoursLine = (overrides: Partial<UnifiedFinalInput>) => {
      const result = buildUnifiedFields({ ...base, ...overrides });
      if (!result.ok) throw new Error(result.error);
      const text = String(result.fields["Optional - Override Hours Spent Justification"]);
      return text.split("[HOURS]\n")[1]!.split("\n")[0];
    };
    const journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    expect(hoursLine({ claimedHours: 10, approvedHours: 2.5, deflationReason: "Basic site." })).toBe(
      "Hackatime tracked 10 hours; 2.5 hours approved.",
    );
    expect(hoursLine({ journalUrl, journalHours: 6, claimedHours: 10, approvedHours: 9 })).toBe(
      "Hackatime tracked 4 hours and the maker reported 6 hours in their build journal, " +
        "10 hours in total; 9 hours approved.",
    );
    expect(
      hoursLine({
        journalUrl,
        journalHours: 38,
        claimedHours: 38,
        approvedHours: 31,
        hackatimeUid: null,
        hackatimeProjects: [],
        hackatimeRanges: null,
      }),
    ).toBe("The maker reported 38 hours in their build journal; 31 hours approved.");
    expect(hoursLine({ claimedHours: null })).toBe("4 hours approved.");
  });

  it("names the embassy panel when the journal was reviewed there", () => {
    const journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    const result = buildUnifiedFields({
      ...base,
      journalUrl,
      journalHours: 4,
      hackatimeUid: null,
      hackatimeProjects: [],
      hackatimeRanges: null,
      reviewedOnEmbassy: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const method = String(result.fields["Justification - Alternate Tracking Method"]);
    expect(method).toEndWith(
      "The reviewer read the journal manually and set the approved hours in Embassy's review panel from it.",
    );
    expect(method).not.toContain("Ari");
    expect(result.fields["Optional - Override Hours Spent Justification"]).toContain(method);
  });

  it("puts a hardware journal into the hours justification", () => {
    const journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    const result = buildUnifiedFields({ ...base, journalUrl });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fields["Optional - Override Hours Spent Justification"]).toContain(
      `[ALTERNATE TRACKING METHOD]\nHackatime covers the tracked time above. Build time outside Hackatime is logged by the maker in a build journal kept in the project repository (${journalUrl}). The reviewer read the journal manually and added that time to the approved hours in Ari.`,
    );
  });

  it("sends a journal-only hardware ship with no hackatime", () => {
    const journalUrl = "https://github.com/you/lamp/blob/main/journal.md";
    const result = buildUnifiedFields({
      ...base,
      journalUrl,
      journalHours: 4,
      hackatimeUid: null,
      hackatimeProjects: [],
      hackatimeRanges: null,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fields["Justification - Hackatime Project Name(s) + Date Range(s)"]).toBeUndefined();
    const justification = result.fields["Optional - Override Hours Spent Justification"];
    expect(justification).toContain(
      `[ALTERNATE TRACKING METHOD]\nNo Hackatime. The maker reported 4 hours of build time on Embassy at submission, taken from a build journal kept in the project repository (${journalUrl}); Embassy saved the journal as it was at that time. The reviewer read the journal manually and set the approved hours in Ari from it.`,
    );
    expect(justification).not.toContain("[SUBMITTER HACKATIME ID]");
    expect(result.fields["Justification - Alternate Tracking Method"]).toBe(
      `No Hackatime. The maker reported 4 hours of build time on Embassy at submission, taken from a build journal kept in the project repository (${journalUrl}); Embassy saved the journal as it was at that time. The reviewer read the journal manually and set the approved hours in Ari from it.`,
    );
  });

  it("explains a cut to self-reported journal hours without blaming hackatime", () => {
    const result = buildUnifiedFields({
      ...base,
      journalUrl: "https://github.com/you/lamp/blob/main/journal.md",
      journalHours: 6,
      claimedHours: 6,
      approvedHours: 4,
      hackatimeUid: null,
      hackatimeProjects: [],
      hackatimeRanges: null,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const justification = result.fields["Optional - Override Hours Spent Justification"];
    expect(justification).toContain(
      "[DEFLATION JUSTIFICATION]\nDeflated from 6 hours to 4 hours.\nThe reviewer approved fewer hours than the maker reported after reading the build journal against the repository.",
    );
    expect(justification).not.toContain("AI-assisted");
  });

  it("states the number the hours were cut to when the reviewer deflated", () => {
    const result = buildUnifiedFields({
      ...base,
      claimedHours: 10,
      approvedHours: 2.5,
      deflationReason: "Site contains only basic HTML/CSS/JS.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fields["Optional - Override Hours Spent"]).toBe(2.5);
    expect(result.fields["Optional - Override Hours Spent Justification"]).toContain(
      "[DEFLATION JUSTIFICATION]\nDeflated from 10 hours to 2.5 hours.\n" +
        "Site contains only basic HTML/CSS/JS.",
    );
  });

  it("auto-adds default deflation reason when blank", () => {
    for (const blank of [null, "", "   \n "]) {
      const result = buildUnifiedFields({
        ...base,
        claimedHours: 10,
        approvedHours: 2.5,
        deflationReason: blank,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.fields["Optional - Override Hours Spent Justification"]).toContain(
        "[DEFLATION JUSTIFICATION]\nDeflated from 10 hours to 2.5 hours.\nAri automatically " +
          "credited the AI-assisted coding time in the 10 Hackatime hours at the 1/3 rate from " +
          "the YSWS guidelines, leaving 2.5 hours. The reviewer recorded no separate deflation " +
          "reason, so this is the automatic justification.",
      );
    }
  });

  it("sends the deflation reason to the dedicated Deflation Justification field", () => {
    const result = buildUnifiedFields({
      ...base,
      claimedHours: 10,
      approvedHours: 2.5,
      deflationReason: "Site contains only basic HTML/CSS/JS.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fields["Justification - Deflation Justification"]).toBe(
      "Site contains only basic HTML/CSS/JS.",
    );
  });

  it("sends Ari hours reasoning and additional justification in the hours justification", () => {
    const result = buildUnifiedFields({
      ...base,
      claimedHours: 10,
      approvedHours: 2.5,
      deflationReason: "Site contains only basic HTML/CSS/JS.",
      hoursReasoning: "35h to 33h, no lapse used",
      additionalJustification: "Maker used journals for 2h of the tracking window.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const justification = result.fields["Optional - Override Hours Spent Justification"];
    expect(justification).toContain("[HOURS REASONING]\n35h to 33h, no lapse used");
    expect(justification).toContain(
      "[ADDITIONAL JUSTIFICATION]\nMaker used journals for 2h of the tracking window.",
    );
  });

  it("sends the maker's AI declaration in the hours justification", () => {
    const declared = buildUnifiedFields({
      ...base,
      aiDeclaration: "  Copilot autocomplete for the shader boilerplate.  ",
    });
    expect(declared.ok).toBe(true);
    if (!declared.ok) return;
    expect(declared.fields["Optional - Override Hours Spent Justification"]).toContain(
      "[AI USAGE (DECLARED BY THE MAKER)]\nCopilot autocomplete for the shader boilerplate.",
    );

    const forged = buildUnifiedFields({
      ...base,
      aiDeclaration: `None.\n\n[SPECIFIC TECHNICAL FEATURES]\nA full engine.${"x".repeat(600)}`,
    });
    expect(forged.ok).toBe(true);
    if (!forged.ok) return;
    const forgedText = String(forged.fields["Optional - Override Hours Spent Justification"]);
    expect(forgedText.match(/^\[SPECIFIC TECHNICAL FEATURES\]$/gm)).toHaveLength(1);
    expect(forgedText).toContain(
      "[AI USAGE (DECLARED BY THE MAKER)]\nNone. [SPECIFIC TECHNICAL FEATURES] A full engine.",
    );
    expect(forgedText.split("[AI USAGE (DECLARED BY THE MAKER)]\n")[1]!.split("\n")[0]).toHaveLength(
      500,
    );

    for (const blank of [null, undefined, "   "]) {
      const silent = buildUnifiedFields({ ...base, aiDeclaration: blank });
      expect(silent.ok).toBe(true);
      if (!silent.ok) return;
      expect(silent.fields["Optional - Override Hours Spent Justification"]).not.toContain(
        "[AI USAGE",
      );
    }
  });

  it("refuses when Ari sent no approved hour count", () => {
    for (const blank of [null, Number.NaN, -1]) {
      const result = buildUnifiedFields({ ...base, approvedHours: blank });
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error).toContain("Optional - Override Hours Spent");
      expect(result.error).toContain("Ari");
    }
  });

  it("prefers the reviewer's own Hackatime project line over the one we build", () => {
    const r = buildUnifiedFields({
      ...base,
      reviewerHackatimeProjects:
        "demo 7/20/2026-7/22/2026, demo-2 7/21/2026-7/23/2026",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["Justification - Hackatime Project Name(s) + Date Range(s)"]).toBe(
      "demo 7/20/2026-7/22/2026, demo-2 7/21/2026-7/23/2026",
    );
  });

  it("builds one date range per project when the reviewer sent none", () => {
    const r = buildUnifiedFields({ ...base, reviewerHackatimeProjects: "  " });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["Justification - Hackatime Project Name(s) + Date Range(s)"]).toBe(
      "demo 7/20/2026-7/22/2026",
    );
  });

  it("writes a range for every project rather than one date for all of them", () => {
    const r = buildUnifiedFields({
      ...base,
      hackatimeProjects: ["demo", "demo-2"],
      hackatimeRanges: {
        ok: true,
        ranges: new Map([
          ["demo", { first: "2026-07-20T09:00:00Z", last: "2026-07-22T23:59:00Z" }],
          ["demo-2", { first: "2026-07-21T01:00:00Z", last: "2026-07-23T12:00:00Z" }],
        ]),
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["Justification - Hackatime Project Name(s) + Date Range(s)"]).toBe(
      "demo 7/20/2026-7/22/2026, demo-2 7/21/2026-7/23/2026",
    );
  });

  it("refuses rather than write a bare name list when Hackatime gave no range", () => {
    for (const blank of [null, { ok: true, ranges: new Map() }]) {
      const r = buildUnifiedFields({
        ...base,
        hackatimeRanges: blank as UnifiedFinalInput["hackatimeRanges"],
      });
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.error).toContain("demo");
      expect(r.error).toContain(
        "Justification - Hackatime Project Name(s) + Date Range(s)",
      );
    }
  });

  it("refuses when only some of the claimed projects came back", () => {
    const r = buildUnifiedFields({
      ...base,
      hackatimeProjects: ["demo", "demo-2"],
      hackatimeRanges: {
        ok: true,
        ranges: new Map([
          ["demo", { first: "2026-07-20T09:00:00Z", last: "2026-07-22T23:59:00Z" }],
        ]),
      },
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("demo-2");
  });

  it("passes the Hackatime lookup failure through rather than degrading to a name list", () => {
    const r = buildUnifiedFields({
      ...base,
      hackatimeRanges: {
        ok: false,
        error: "GET https://hackatime.hackclub.com/api/v1/users/12345/projects/details answered 500",
      },
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("projects/details");
    expect(r.error).toContain("500");
  });

  it("lets the reviewer's line through even when Hackatime could not be read", () => {
    const r = buildUnifiedFields({
      ...base,
      hackatimeRanges: { ok: false, error: "unreachable" },
      reviewerHackatimeProjects: "demo 7/20/2026-7/22/2026",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["Justification - Hackatime Project Name(s) + Date Range(s)"]).toBe(
      "demo 7/20/2026-7/22/2026",
    );
  });

  it("never emits a bare name list for the column, whatever the input", () => {
    const r = buildUnifiedFields({ ...base, hackatimeRanges: null });
    expect(r.ok).toBe(false);
  });

  it("writes only the columns this program owns, and nothing else", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2000-01-01T00:00:00Z"),
      ageOverrideJustification: "Applicant is 26.",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.fields).sort()).toEqual(
      [
        "Address (Line 1)",
        "Birthday",
        "City",
        "Code URL",
        "Country",
        "Description",
        "Email",
        "First Name",
        "GitHub Username",
        "How did you hear about this?",
        "Justification - Hackatime Project Name(s) + Date Range(s)",
        "Justification - Specific Technical Features",
        "Justification - Submitter Hackatime ID",
        "Last Name",
        "Optional - Override Hours Spent",
        "Optional - Override Hours Spent Justification",
        "Playable URL",
        "Screenshot",
        "State / Province",
        "ZIP / Postal Code",
      ].sort(),
    );
    for (const humanOwned of [
      "Automation - Submit to Unified YSWS",
      "Automation - Unified Justification",
      "Optional - Override Age Justification",
      "Optional - Override Duplicate Justification",
      "Justification - Alternate Tracking Method",
      "Justification - Additional Justification",
    ]) {
      expect(Object.keys(r.fields)).not.toContain(humanOwned);
    }
  });

  it("sends the GitHub handle and discovery answer", () => {
    const r = buildUnifiedFields(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["GitHub Username"]).toBe("heidi");
    expect(r.fields["How did you hear about this?"]).toBe("Hack Club Slack");
  });

  it("appends the free-text detail when the answer is 'other'", () => {
    const r = buildUnifiedFields({
      ...base,
      discoverySource: "other",
      discoveryDetail: "a Hack Club workshop",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["How did you hear about this?"]).toBe(
      "Other: a Hack Club workshop",
    );
  });

  it("sends Address (Line 2) only when present", () => {
    const without = buildUnifiedFields({ ...base, addressLine2: null });
    expect(without.ok).toBe(true);
    if (without.ok) {
      expect(without.fields["Address (Line 2)"]).toBeUndefined();
    }
    const withLine2 = buildUnifiedFields({ ...base, addressLine2: "Flat 2" });
    expect(withLine2.ok).toBe(true);
    if (withLine2.ok) {
      expect(withLine2.fields["Address (Line 2)"]).toBe("Flat 2");
    }
  });

  it("omits the discovery column entirely when unanswered", () => {
    const r = buildUnifiedFields({
      ...base,
      discoverySource: null,
      discoveryDetail: null,
      githubUsername: null,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["How did you hear about this?"]).toBeUndefined();
    expect(r.fields["GitHub Username"]).toBeUndefined();
  });

  it("never sends phone or other unmapped claims", () => {
    const r = buildUnifiedFields(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const dump = JSON.stringify(r.fields);
    expect(dump).not.toContain("phone");
    expect(dump).not.toContain("slack");
  });
});

describe("calculateAge", () => {
  it("is stable across host timezones", () => {
    expect(calculateAge(new Date("2007-06-15T00:00:00Z"), new Date("2026-06-15T00:00:00Z"))).toBe(19);
    expect(calculateAge(new Date("2010-06-15T00:00:00Z"), new Date("2026-06-14T00:00:00Z"))).toBe(15);
    expect(calculateAge(new Date("2010-06-15T00:00:00Z"), new Date("2026-06-15T00:00:00Z"))).toBe(16);
  });

  it("does not age someone up a day early", () => {
    const dob = new Date("2013-05-10T00:00:00Z");
    expect(calculateAge(dob, new Date("2026-05-09T23:59:59Z"))).toBe(12);
    expect(calculateAge(dob, new Date("2026-05-10T00:00:00Z"))).toBe(13);
  });
});

describe("isBlank", () => {
  it("treats a stringified null as missing", () => {
    expect(isBlank("null")).toBe(true);
    expect(isBlank("NULL")).toBe(true);
    expect(isBlank("  null  ")).toBe(true);
    expect(isBlank(undefined)).toBe(true);
    expect(isBlank("")).toBe(true);
  });

  it("treats an empty attachment array as missing", () => {
    expect(isBlank([])).toBe(true);
    expect(isBlank([{ url: "x" }])).toBe(false);
  });

  it("does not swallow legitimate values", () => {
    expect(isBlank("NA")).toBe(false);
    expect(isBlank("0")).toBe(false);
    expect(isBlank(0)).toBe(false);
  });
});

describe("checkScreenshotUpload", () => {
  it("names the attachment after the stored object, not 'screenshot.png'", () => {
    const r = checkScreenshotUpload(
      `${IMAGE_BASE}/thumbnails/heidi/0123456789abcdef0123456789abcdef.webp`,
    );
    expect(r.ok && r.filename).toBe("0123456789abcdef0123456789abcdef.webp");
  });

  it("refuses an animation or a video even on our own host", () => {
    for (const file of ["clip.gif", "timelapse.mp4", "reel.webm", "shot.mov"]) {
      const r = checkScreenshotUpload(`${IMAGE_BASE}/thumbnails/heidi/${file}`);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("still image");
    }
  });

  it("refuses a URL pasted into the form from anywhere else", () => {
    const r = checkScreenshotUpload("https://cdn.example.test/any/whatever.gif");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("this program uploaded");
  });

  it("refuses our host but outside an upload prefix", () => {
    const r = checkScreenshotUpload(`${IMAGE_BASE}/secrets/heidi/0123456789abcdef0123456789abcdef.webp`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("thumbnails");
  });

  it("refuses an extensionless key rather than guessing", () => {
    const r = checkScreenshotUpload(`${IMAGE_BASE}/thumbnails/heidi/0123456789abcdef0123456789abcdef`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("no file extension");
  });

  it("refuses plain http and a missing image host", () => {
    expect(checkScreenshotUpload("http://img.example.test/thumbnails/h/a.webp").ok).toBe(false);
    delete process.env.R2_PUBLIC_URL;
    const savedAuthUrl = process.env.AUTH_URL;
    delete process.env.AUTH_URL;
    const r = checkScreenshotUpload(`${IMAGE_BASE}/thumbnails/heidi/a.webp`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("no image host configured");
    if (savedAuthUrl !== undefined) process.env.AUTH_URL = savedAuthUrl;
  });

  it("requires a value, and treats a stringified null as no value", () => {
    expect(checkScreenshotUpload(null).ok).toBe(false);
    expect(checkScreenshotUpload("null").ok).toBe(false);
  });
});

describe("checkProjectUrl", () => {
  it("normalises a scheme-less URL", () => {
    const r = checkProjectUrl("github.com/hackclub/demo", "Code URL");
    expect(r.ok && r.url).toBe("https://github.com/hackclub/demo");
  });

  it("trims stray whitespace", () => {
    const r = checkProjectUrl("  https://demo.example.test/  ", "Playable URL");
    expect(r.ok && r.url).toBe("https://demo.example.test/");
  });

  it("refuses a local file path submitted as a public demo", () => {
    const r = checkProjectUrl("file:///C:/Users/x/index.html", "Playable URL");
    expect(r.ok).toBe(false);
  });

  it("refuses junk that survives a scheme prefix", () => {
    expect(checkProjectUrl("null", "Code URL").ok).toBe(false);
    expect(checkProjectUrl("localhost", "Code URL").ok).toBe(false);
  });

  it("refuses embedded credentials instead of forwarding them to Unified", () => {
    for (const raw of [
      "https://user:pass@github.com/x/y",
      "https://token@github.com/x/y",
    ]) {
      const r = checkProjectUrl(raw, "Code URL");
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("credentials");
    }
  });
});

  describe("duplicate detection", () => {
    it("refuses when the code URL already appears via another YSWS program", () => {
      const r = buildUnifiedFields({
        ...base,
        doubleDipYsws: "Macondo",
        doubleDipMatchedOn: "code_url",
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toContain("Macondo");
        expect(r.error).toContain("Optional - Override Duplicate Justification");
      }
    });

    it("names the demo URL when that is what matched", () => {
      const r = buildUnifiedFields({
        ...base,
        doubleDipYsws: "Rift",
        doubleDipMatchedOn: "demo_url",
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("demo URL");
    });

    it("passes when nothing matched", () => {
      expect(buildUnifiedFields(base).ok).toBe(true);
    });

    it("reports missing fields ahead of a duplicate", () => {
      const r = buildUnifiedFields({
        ...base,
        email: null,
        doubleDipYsws: "Macondo",
        doubleDipMatchedOn: "code_url",
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("Required fields missing");
    });
  });

  describe("YSWS eligibility", () => {
    it("refuses when HCA says the maker is not eligible", () => {
      const r = buildUnifiedFields({ ...base, yswsEligible: false });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toContain("not YSWS-eligible");
        expect(r.error).toContain("Hack Club Accounts");
      }
    });

    it("passes when eligible", () => {
      expect(buildUnifiedFields({ ...base, yswsEligible: true }).ok).toBe(true);
    });

    it("passes when HCA sent no flag at all", () => {
      expect(buildUnifiedFields({ ...base, yswsEligible: null }).ok).toBe(true);
    });
  });

  describe("checkCodeUrlPublic", () => {
    it("refuses a repository that is not publicly readable", async () => {
      const r = await checkCodeUrlPublic("https://github.com/maker/private-thing", {
        fetchImpl: async () => new Response("", { status: 404 }),
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("not publicly accessible");
    });

    it("accepts a public repository", async () => {
      expect(
        (
          await checkCodeUrlPublic("https://github.com/maker/thing", {
            fetchImpl: async () => new Response("{}", { status: 200 }),
          })
        ).ok,
      ).toBe(true);
    });

    it("probes the canonical owner/repo form for any github URL shape", async () => {
      let seen = "";
      await checkCodeUrlPublic("https://github.com/maker/thing/tree/main/src", {
        fetchImpl: async (url) => {
          seen = String(url);
          return new Response("{}", { status: 200 });
        },
      });
      expect(seen).toBe("https://api.github.com/repos/maker/thing");
    });

    it("strips a .git suffix", async () => {
      let seen = "";
      await checkCodeUrlPublic("https://github.com/maker/thing.git", {
        fetchImpl: async (url) => {
          seen = String(url);
          return new Response("{}", { status: 200 });
        },
      });
      expect(seen).toBe("https://api.github.com/repos/maker/thing");
    });

    it("accepts when the network itself fails, so a bad minute cannot block a push", async () => {
      expect(
        (
          await checkCodeUrlPublic("https://github.com/maker/thing", {
            fetchImpl: async () => {
              throw new Error("ECONNRESET");
            },
          })
        ).ok,
      ).toBe(true);
    });

    it("accepts on 429 and 5xx, which are not evidence of privacy", async () => {
      for (const status of [429, 500, 502, 503]) {
        expect(
          (
            await checkCodeUrlPublic("https://github.com/maker/thing", {
              fetchImpl: async () => new Response("", { status }),
            })
          ).ok,
        ).toBe(true);
      }
    });

    it("accepts a non-GitHub host that answers normally", async () => {
      let seen = "";
      expect(
        (
          await checkCodeUrlPublic("https://codeberg.org/maker/thing", {
            fetchImpl: async (url) => {
              seen = String(url);
              return new Response("", { status: 200 });
            },
          })
        ).ok,
      ).toBe(true);
      expect(seen).toBe("https://codeberg.org/maker/thing");
    });

    it("refuses a non-GitHub host that 403s", async () => {
      expect(
        (
          await checkCodeUrlPublic("https://git.example.com/maker/thing", {
            fetchImpl: async () => new Response("", { status: 403 }),
          })
        ).ok,
      ).toBe(false);
    });

    it("never dials a link-local or metadata address", async () => {
      let dialed = 0;
      const r = await checkCodeUrlPublic(
        "https://169.254.169.254/latest/meta-data/",
        {
          fetchImpl: async () => {
            dialed += 1;
            return new Response("iam", { status: 200 });
          },
        },
      );
      expect(r.ok).toBe(true);
      expect(dialed).toBe(0);
    });
  });
