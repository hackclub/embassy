export type MakerReviewStage = {
  label: string;
  detail: string;
};

// pending phases share one label so the pipeline's internals stay internal;
// the detail sentence is where the stage differs
const stageText: Record<string, MakerReviewStage> = {
  processing: {
    label: "in review",
    detail: "We have your project and it is joining the review queue.",
  },
  review: {
    label: "in review",
    detail:
      "Your project is in the review queue, waiting for a reviewer to pick it up.",
  },
  fraud_review: {
    label: "in review",
    detail:
      "Your project is going through some extra checks first. You do not need to do anything.",
  },
  under_review: {
    label: "in review",
    detail: "A reviewer is looking at your project right now.",
  },
  second_pass: {
    label: "in review",
    detail: "Your project is getting a second look before the final decision.",
  },
  reviewed: {
    label: "reviewed",
    detail:
      "The review is finished. The outcome will show on your project shortly.",
  },
  withdrawn: {
    label: "withdrawn",
    detail: "This ship is no longer in review. Ship it again whenever you want.",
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
