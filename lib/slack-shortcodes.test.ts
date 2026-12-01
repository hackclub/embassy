import { describe, expect, it } from "bun:test";
import { emojiShortcodesInText } from "@/lib/slack-shortcodes";

describe("emojiShortcodesInText", () => {
  it("finds, lowercases, and dedupes shortcodes", () => {
    expect(emojiShortcodesInText(":uuh: and :UH: and :uuh: and :tada:")).toEqual(
      ["uuh", "uh", "tada"],
    );
  });

  it("supports hyphens, underscores, digits, and plus", () => {
    expect(
      emojiShortcodesInText(":man-woman-girl-boy: :1st_place_medal: :+1:"),
    ).toEqual(["man-woman-girl-boy", "1st_place_medal", "+1"]);
  });

  it("ignores text that is not a shortcode", () => {
    expect(emojiShortcodesInText("https://example.com/a:b:c")).toEqual([
      "b",
    ]);
  });
});
