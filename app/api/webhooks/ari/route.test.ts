import { describe, expect, it } from "bun:test";
import type { AriReview } from "@hackclub/ari";
import { reviewerJustification } from "@/lib/ari-review-fields";

function review(justification: AriReview["justification"]): AriReview {
  return { note_to_maker: "", reviewer: null, justification };
}

describe("reviewerJustification", () => {
  it("keeps the reviewer's technical features and Hackatime line as they arrived", () => {
    const stored = reviewerJustification(
      review({
        technical_features: "Raytracer from scratch in C++ with a BVH.",
        hackatime_projects: "demo 7/20/2026-7/22/2026, demo-2 7/21/2026-7/23/2026",
      }),
    );
    expect(stored).toEqual({
      ariTechnicalFeatures: "Raytracer from scratch in C++ with a BVH.",
      ariHackatimeProjects: "demo 7/20/2026-7/22/2026, demo-2 7/21/2026-7/23/2026",
    });
  });

  it("stores nothing when Ari sent no justification at all", () => {
    expect(reviewerJustification(review(undefined))).toEqual({});
    expect(reviewerJustification(review({}))).toEqual({});
  });

  it("leaves a recorded value alone rather than clearing it with a blank one", () => {
    for (const blank of ["", "   ", "\n\t"]) {
      expect(
        reviewerJustification(
          review({ technical_features: blank, hackatime_projects: blank }),
        ),
      ).toEqual({});
    }
  });

  it("stores neither the rest of the block nor anything the push does not read", () => {
    const stored = reviewerJustification(
      review({
        hackatime_projects: "demo",
        hackatime_user_id: "12345",
        lapse_links: "https://lapse.hackclub.com/timelapse/abc",
        technical_features: "A BVH and a physically based material model.",
        deflation_reason: "Cut two README edits.",
        time_evidence: "6 commits",
        supporting_evidence: "a timelapse",
        hours_reasoning: "35h to 33h",
        additional_justification: "no Lapse used",
        unified_db_record: "rec123",
      }),
    );
    expect(Object.keys(stored).sort()).toEqual([
      "ariHackatimeProjects",
      "ariTechnicalFeatures",
    ]);
  });
});
