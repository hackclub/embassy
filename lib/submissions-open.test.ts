import { describe, expect, test } from "bun:test";
import { submissionsOpen, SUBMISSIONS_CLOSED_MESSAGE } from "./submissions-open";

describe("submissions are held shut until the programme opens", () => {
  test("unset means shut, so an env nobody configured cannot ship projects", () => {
    const before = process.env.FEATURE_SUBMISSIONS;
    delete process.env.FEATURE_SUBMISSIONS;
    expect(submissionsOpen()).toBe(false);
    if (before === undefined) delete process.env.FEATURE_SUBMISSIONS;
    else process.env.FEATURE_SUBMISSIONS = before;
  });

  test("only the exact string opens the door", () => {
    const before = process.env.FEATURE_SUBMISSIONS;
    for (const v of ["1", "yes", "on", ""]) {
      process.env.FEATURE_SUBMISSIONS = v;
      expect(submissionsOpen()).toBe(false);
    }
    for (const v of ["true", "TRUE", " true "]) {
      process.env.FEATURE_SUBMISSIONS = v;
      expect(submissionsOpen()).toBe(true);
    }
    if (before === undefined) delete process.env.FEATURE_SUBMISSIONS;
    else process.env.FEATURE_SUBMISSIONS = before;
  });

  test("the maker is told why, not just refused", () => {
    expect(SUBMISSIONS_CLOSED_MESSAGE).toContain("aren't open yet");
  });
});