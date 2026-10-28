import { describe, expect, test } from "bun:test";
import { toSlackMarkdown } from "@/lib/slack-markdown";

describe("slack markdown", () => {
  test("converts markdown bold and italics", () => {
    expect(toSlackMarkdown("There are **2 projects** and _3 users_")).toBe(
      "There are *2 projects* and _3 users_",
    );
    expect(toSlackMarkdown("__urgent__")).toBe("_urgent_");
  });

  test("converts links", () => {
    expect(toSlackMarkdown("see [the queue](https://example.com/queue)")).toBe(
      "see <https://example.com/queue|the queue>",
    );
  });

  test("converts headings", () => {
    expect(toSlackMarkdown("## Today\nrest")).toBe("*Today*\nrest");
  });

  test("leaves plain text alone", () => {
    expect(toSlackMarkdown("nothing to change")).toBe("nothing to change");
  });
});
