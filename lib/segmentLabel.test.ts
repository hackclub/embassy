import { describe, expect, test } from "bun:test";
import { segmentLabel } from "./segmentLabel";

describe("segmentLabel", () => {
  test("uses overrides for known segments", () => {
    expect(segmentLabel("orders")).toBe("Passport orders");
    expect(segmentLabel("mcp")).toBe("MCP");
  });

  test("splits camelCase segments", () => {
    expect(segmentLabel("projectTools")).toBe("Project tools");
  });

  test("splits kebab-case segments", () => {
    expect(segmentLabel("create-order")).toBe("Create passport order");
    expect(segmentLabel("register-organizer")).toBe("Register organizer");
  });

  test("capitalizes single words", () => {
    expect(segmentLabel("raffle")).toBe("Raffle");
    expect(segmentLabel("batches")).toBe("Batches");
  });
});
