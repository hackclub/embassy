import { describe, expect, it } from "bun:test";
import {
  archivedHackatimeError,
  missingHackatimeError,
} from "./submission-errors";

describe("missingHackatimeError", () => {
  it("names the missing project and carries a machine-readable code", () => {
    const result = missingHackatimeError(["apex.fallout"]);
    expect(result.code).toBe("hackatime-missing");
    expect(result.error).toContain("apex.fallout");
  });

  it("tells the maker where to fix it, not just to fix it", () => {
    const result = missingHackatimeError(["apex.fallout"]);
    expect(result.error).toMatch(/Edit/i);
  });

  it("hints at the picker cache when a rename just happened", () => {
    const result = missingHackatimeError(["GitPurge"]);
    expect(result.error).toMatch(/wait a minute/i);
  });
});

describe("archivedHackatimeError", () => {
  it("names the archived project and says unarchive, not re-pick", () => {
    const result = archivedHackatimeError(["GitPurge"]);
    expect(result.code).toBe("hackatime-archived");
    expect(result.error).toContain("GitPurge");
    expect(result.error).toMatch(/Unarchive/i);
    expect(result.error).not.toMatch(/isn't on your Hackatime account/);
  });
});
