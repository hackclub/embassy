import { describe, expect, test } from "bun:test";
import { buildMrz, checkDigit, fitField } from "./mrz";
import { formatPassportDate, type PassportData } from "./passportData";

const sample: PassportData = {
  type: "P",
  code: "HC",
  slackId: "UEXAMPLE1",
  username: "Example User",
  nationality: "HACK CLUB",
  dateOfBirth: new Date(Date.UTC(2008, 9, 13)),
  dateOfIssue: new Date(Date.UTC(2025, 2, 14)),
  dateOfExpiry: new Date(Date.UTC(9999, 2, 14)),
  issuingOffice: "HACK CLUB",
  authority: "EMBASSY OF HACK CLUB",
  photoUrl: null,
};

describe("checkDigit", () => {
  test("matches the icao 9303 examples", () => {
    expect(checkDigit("L898902C3")).toBe("6");
    expect(checkDigit("740812")).toBe("2");
    expect(checkDigit("120415")).toBe("9");
  });

  test("treats filler as zero", () => {
    expect(checkDigit("<<<<<<")).toBe("0");
  });
});

describe("fitField", () => {
  test("pads with filler", () => {
    expect(fitField("AB", 5)).toBe("AB<<<");
  });

  test("truncates long values", () => {
    expect(fitField("ABCDEFGHIJ", 9)).toBe("ABCDEFGHI");
  });
});

describe("buildMrz", () => {
  test("always returns two 44 character lines", () => {
    const long = buildMrz({
      ...sample,
      username: "a".repeat(80),
      slackId: "x".repeat(30),
    });
    const empty = buildMrz({
      ...sample,
      username: null,
      slackId: null,
      dateOfBirth: null,
      dateOfExpiry: null,
    });
    for (const [first, second] of [buildMrz(sample), long, empty]) {
      expect(first).toHaveLength(44);
      expect(second).toHaveLength(44);
    }
  });

  test("is deterministic and well formed", () => {
    const [first, second] = buildMrz(sample);
    expect(buildMrz(sample)).toEqual([first, second]);
    expect(first.startsWith("P<HC")).toBe(true);
    expect(first.slice(5, 17)).toBe("EXAMPLE<USER");
    expect(second.slice(0, 10)).toBe(`UEXAMPLE1${checkDigit("UEXAMPLE1")}`);
    expect(second.slice(13, 19)).toBe("081013");
  });
});

describe("formatPassportDate", () => {
  test("formats day month year", () => {
    expect(formatPassportDate(new Date(Date.UTC(2008, 9, 13)))).toBe(
      "13 OCT 2008",
    );
  });

  test("renders a dash for missing dates", () => {
    expect(formatPassportDate(null)).toBe("--");
  });
});
