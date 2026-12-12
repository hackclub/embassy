import { describe, expect, test } from "bun:test";
import { userLookupWhere } from "./userLookup";

describe("project tools user lookup", () => {
  test("email is only matched for viewers with pii access", () => {
    expect(userLookupWhere("a@example.com", true).OR).toContainEqual({
      email: "a@example.com",
    });
    const withoutPii = userLookupWhere("a@example.com", false).OR;
    expect(withoutPii).toEqual([
      { id: "a@example.com" },
      { slackId: "a@example.com" },
    ]);
    expect(withoutPii.some((match) => "email" in match)).toBe(false);
  });
});
