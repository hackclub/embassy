import { describe, expect, test } from "bun:test";
import type { AriReviewField } from "@hackclub/ari";
import { reviewMarksValidZine } from "./validZine";

function checkbox(key: string, value: unknown): AriReviewField {
  return { key, label: key, type: "checkbox", value };
}

describe("reviewMarksValidZine", () => {
  test("is true only when the reviewer ticked valid_zine", () => {
    expect(reviewMarksValidZine([checkbox("valid_zine", true)])).toBe(true);
    expect(
      reviewMarksValidZine([
        checkbox("other", true),
        checkbox("valid_zine", true),
      ]),
    ).toBe(true);
  });

  test("is false when unticked, missing or not a real boolean", () => {
    expect(reviewMarksValidZine([checkbox("valid_zine", false)])).toBe(false);
    expect(reviewMarksValidZine([checkbox("valid_zine", "true")])).toBe(false);
    expect(reviewMarksValidZine([checkbox("valid_zine", null)])).toBe(false);
    expect(reviewMarksValidZine([checkbox("other", true)])).toBe(false);
    expect(reviewMarksValidZine([])).toBe(false);
    expect(reviewMarksValidZine(undefined)).toBe(false);
    expect(reviewMarksValidZine(null)).toBe(false);
  });
});
