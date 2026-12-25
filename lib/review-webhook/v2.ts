import type { AriReview } from "@hackclub/ari";

type Loose = Record<string, unknown>;

function asRecord(value: unknown): Loose | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Loose)
    : null;
}

export function eventSequence(event: unknown): number | null {
  const sequence = asRecord(event)?.sequence;
  return typeof sequence === "number" &&
    Number.isInteger(sequence) &&
    sequence >= 1
    ? sequence
    : null;
}

export function permanentRejection(event: unknown): boolean {
  return asRecord(asRecord(event)?.rejection)?.permanent === true;
}

export function aiProjectLabel(event: unknown): boolean | null {
  if (asRecord(event)?.ai_project === true) return true;
  return eventSequence(event) === null ? null : false;
}

export function approvedReview(event: { review: AriReview }): AriReview {
  const review = event.review;
  if (review.justification) return review;
  const stages = asRecord(event)?.stages;
  if (!Array.isArray(stages)) return review;
  for (const stage of [...stages].reverse()) {
    const block = asRecord(stage);
    const handbook = asRecord(block?.handbook);
    if ((block?.stage === "t3" || block?.stage === "t2") && handbook) {
      return {
        ...review,
        justification: handbook as AriReview["justification"],
      };
    }
  }
  return review;
}
