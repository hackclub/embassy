import { describe, expect, it } from "bun:test";
import { buildUnifiedFields, calculateAge, type UnifiedFinalInput } from "./unified";

const base: UnifiedFinalInput = {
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
  screenshotUrl: "https://example.test/shot.png",
  description: "A demo project.",
  githubUsername: "heidi",
  discoverySource: "slack",
  discoveryDetail: null,
  hackatimeUid: "12345",
  hackatimeProjects: ["demo"],
  hackatimeStartDate: "2026-06-01",
  lapseLinks: ["https://lapse.hackclub.com/timelapse/abc"],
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
    expect(
      r.fields["Justification - Lapse Links, comma-separated"],
    ).toContain("lapse.hackclub.com");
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

  it("forwards over-18 so the receiving automation can apply its override", () => {
    // The receiving script rejects 19+ only without an age-override
    // justification, so a hard block here would strand an approved submission.
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2000-01-01T00:00:00Z"),
    });
    expect(r.ok).toBe(true);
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
      // Omitted, not null: an explicit null would clear a cell that a human
      // may have filled in on the receiving side.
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
  it("matches the automation script's birthday math", () => {
    expect(calculateAge(new Date("2010-06-15T00:00:00Z"), new Date("2026-06-14T00:00:00Z"))).toBe(15);
    expect(calculateAge(new Date("2010-06-15T00:00:00Z"), new Date("2026-06-15T00:00:00Z"))).toBe(16);
  });
});
