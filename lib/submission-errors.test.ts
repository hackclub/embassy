import { describe, expect, it } from "bun:test";
import { missingHackatimeError } from "./submission-errors";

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
});
