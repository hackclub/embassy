export type MakerReviewStage = {
  label: string;
  detail: string;
};

// keys are thesis stages, not tier numbers: review is T1, under_review T2, second_pass T3
const stageText: Record<string, MakerReviewStage> = {
  processing: {
    label: "queued",
    detail: "We have your project and it is joining the review queue.",
  },
  review: {
    label: "in T1 review",
    detail:
      "Your project is in T1, the first review. A reviewer checks that it works and matches what you shipped.",
  },
  fraud_review: {
    label: "in fraud review",
    detail:
      "Your project passed T1 and is going through fraud review, where your logged time is checked. You do not need to do anything.",
  },
  under_review: {
    label: "in T2 review",
    detail:
      "Your project is in T2, where a reviewer looks at your hours and decides what gets approved.",
  },
  second_pass: {
    label: "in T3 review",
    detail:
      "Your project is in T3, the final check before the decision is sent.",
  },
  reviewed: {
    label: "reviewed",
    detail:
      "The review is finished. The outcome will show on your project shortly.",
  },
  withdrawn: {
    label: "withdrawn",
    detail:
      "This ship is no longer in review. Ship it again whenever you want.",
  },
  reverted: {
    label: "reverted",
    detail:
      "The decision on this ship was taken back. Change whatever you want and send it again as a new ship.",
  },
};

export function makerReviewStage(
  ariPhase: string | null | undefined,
): MakerReviewStage | null {
  if (typeof ariPhase !== "string") return null;
  return stageText[ariPhase] ?? null;
}
