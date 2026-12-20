import { describe, expect, test } from "bun:test";
import { makerReviewStage } from "./makerReviewStage";

describe("makerReviewStage", () => {
  test("maps every real thesis phase to maker text", () => {
    const phases = [
      "processing",
      "review",
      "fraud_review",
      "under_review",
      "second_pass",
      "reviewed",
      "withdrawn",
      "reverted",
    ];
    for (const phase of phases) {
      const stage = makerReviewStage(phase);
      expect(stage).not.toBeNull();
      expect(stage?.label.length).toBeGreaterThan(0);
      expect(stage?.detail.length).toBeGreaterThan(0);
    }
  });

  test("pending phases name the review stage the ship is in", () => {
    expect(makerReviewStage("processing")?.label).toBe("queued");
    expect(makerReviewStage("review")?.label).toBe("in T1 review");
    expect(makerReviewStage("fraud_review")?.label).toBe("in fraud review");
    expect(makerReviewStage("under_review")?.label).toBe("in T2 review");
    expect(makerReviewStage("second_pass")?.label).toBe("in T3 review");
  });

  test("null, missing and unknown phases fall back to null", () => {
    expect(makerReviewStage(null)).toBeNull();
    expect(makerReviewStage(undefined)).toBeNull();
    expect(makerReviewStage("")).toBeNull();
    expect(makerReviewStage("t4.decided")).toBeNull();
  });
});
