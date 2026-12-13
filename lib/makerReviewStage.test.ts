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

  test("pending phases never say which pass or screen the ship is in", () => {
    const pendingPhases = [
      "processing",
      "fraud_review",
      "under_review",
      "second_pass",
    ];
    for (const phase of pendingPhases) {
      expect(makerReviewStage(phase)?.label).toBe("in review");
    }
  });

  test("null, missing and unknown phases fall back to null", () => {
    expect(makerReviewStage(null)).toBeNull();
    expect(makerReviewStage(undefined)).toBeNull();
    expect(makerReviewStage("")).toBeNull();
    expect(makerReviewStage("t4.decided")).toBeNull();
  });
});
