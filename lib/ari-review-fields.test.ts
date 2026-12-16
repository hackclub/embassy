import { describe, expect, it } from "bun:test";
import type { AriReview } from "@hackclub/ari";
import { normalizedLapseLinks, reviewerJustification } from "./ari-review-fields";

function review(justification: Record<string, unknown> | null): AriReview {
  return { note_to_maker: "", reviewer: null, justification } as unknown as AriReview;
}

describe("thesis justification fields", () => {
  it("parses every new field and keeps fraud numbers numeric", () => {
    const stored = reviewerJustification(
      review({
        hours_justification: " T2: ok ",
        duplicate_justification: "team",
        age_justification: "19",
        lapse_links: "https://lapse.example.test/a\nhttps://lapse.example.test/b",
        fraud: { outcome: "passed", trust_score: 7.5, note: "fine", credited_hours: 3, claimed_hours: 4 },
      }),
    );
    expect(stored).toEqual({
      ariHoursJustification: "T2: ok",
      ariDuplicateJustification: "team",
      ariAgeJustification: "19",
      ariLapseLinks: "https://lapse.example.test/a\nhttps://lapse.example.test/b",
      ariFraudOutcome: "passed",
      ariFraudReviewTrustScore: 7.5,
      ariFraudNote: "fine",
      ariFraudCreditedHours: 3,
      ariFraudClaimedHours: 4,
    });
  });

  it("treats null fraud numbers and an empty fraud object as absent", () => {
    expect(
      reviewerJustification(
        review({ fraud: { outcome: "passed", trust_score: null, credited_hours: null } }),
      ),
    ).toEqual({ ariFraudOutcome: "passed" });
    expect(reviewerJustification(review({ fraud: {} }))).toEqual({});
    expect(reviewerJustification(review({ fraud: "passed" }))).toEqual({});
  });

  it("an old payload without the new keys parses as before", () => {
    expect(reviewerJustification(review({ technical_features: "a BVH" }))).toEqual({
      ariTechnicalFeatures: "a BVH",
    });
  });

  it("normalizes lapse links: dedupes, drops non-urls, accepts commas and arrays", () => {
    expect(
      normalizedLapseLinks("https://a.test/1, https://a.test/1\nnot a link\nhttp://a.test/2"),
    ).toBe("https://a.test/1\nhttp://a.test/2");
    expect(normalizedLapseLinks(["https://a.test/1", "https://a.test/2"])).toBe(
      "https://a.test/1\nhttps://a.test/2",
    );
    expect(normalizedLapseLinks("none")).toBeNull();
    expect(normalizedLapseLinks(undefined)).toBeNull();
  });
});
