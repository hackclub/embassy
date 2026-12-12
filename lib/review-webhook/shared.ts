import type { AriCollaborator, AriReview } from "@hackclub/ari";
import {
  findCollaborator,
  teammateReview,
  type TeammateIdentity,
} from "@/lib/ari-team";
import type { createLogger } from "@/lib/logger";
import type { ReviewPlatform } from "@/lib/review-platform";

export const approvedWithoutNote =
  "Shipped! Your project's been approved. Nice one.";
export const changesWithoutNote =
  "The reviewer asked for changes but didn't write down what. Fix whatever you want and send the project again, or ask us and we'll pass it on.";
export const rejectedWithoutNote =
  "Not approved: the reviewer didn't leave a note. You can change whatever you want and send it again, or ask us about it.";

export const revertedReason =
  "The approval was taken back in review. Fix whatever you want and send the project again as a new ship.";

export type ReviewSource = {
  platform: ReviewPlatform;
  actor: "ari" | "thesis";
  label: string;
  log: ReturnType<typeof createLogger>;
};

export type AuditPayload = {
  id: string;
  action: string;
  description: string;
  afterValue: Record<string, unknown>;
};

export type EventContext = {
  source: ReviewSource;
  label: string;
  log: ReviewSource["log"];
  delivered: Record<string, unknown>;
  sync: Record<string, unknown>;
  teammate: TeammateIdentity | null;
};

export class DeliveryNotApplied extends Error {
  constructor(
    readonly retry: boolean,
    readonly context: Record<string, unknown>,
    readonly message_: string,
    readonly audit: AuditPayload | null,
    readonly level: "silent" | "warn" | "error",
  ) {
    super(message_);
    this.name = "DeliveryNotApplied";
  }
}

export function round(hours: number | null | undefined): string {
  return `${Math.round((hours ?? 0) * 10) / 10}h`;
}

export function notApplied(
  retry: boolean,
  level: "silent" | "warn" | "error",
  reason: string,
  context: Record<string, unknown>,
  audit: AuditPayload | null = null,
): never {
  throw new DeliveryNotApplied(retry, context, reason, audit, level);
}

export function replayed(deliveryId: string): never {
  notApplied(false, "silent", "delivery already recorded", { deliveryId });
}

export function resetPhase(event: "review.reverted" | "review.requeued"): {
  phase: string;
  detail: string;
} {
  if (event === "review.reverted")
    return { phase: "reviewed", detail: "reverted" };
  return { phase: "review", detail: "requeued" };
}

export function reviewFor(
  review: AriReview,
  collaborators: AriCollaborator[] | undefined,
  teammate: TeammateIdentity | null,
): AriReview {
  return teammate
    ? teammateReview(review, findCollaborator(collaborators, teammate))
    : review;
}
