import type { Ari } from "@hackclub/ari";
import { getAriClient, isAriEnabled } from "@/lib/ari-client";
import { getThesisClient, isThesisEnabled } from "@/lib/thesis";

export type ReviewPlatform = "thesis" | "ari";

export type PlatformHolder = {
  reviewPlatform: string | null;
  ariSubmissionId: string | null;
};

export function isReviewEnabled(): boolean {
  return isThesisEnabled() || isAriEnabled();
}

// new ships only ever go to thesis once it is configured
export function platformForNewShip(): ReviewPlatform | null {
  if (isThesisEnabled()) return "thesis";
  if (isAriEnabled()) return "ari";
  return null;
}

// rows from before the cutover have an ari id and no platform column
export function platformHolding(row: PlatformHolder): ReviewPlatform | null {
  if (row.reviewPlatform === "thesis") return "thesis";
  if (row.reviewPlatform === "ari") return "ari";
  return row.ariSubmissionId ? "ari" : null;
}

export function clientForPlatform(platform: ReviewPlatform): Ari | null {
  return platform === "thesis" ? getThesisClient() : getAriClient();
}

export function platformLabel(platform: ReviewPlatform): string {
  return platform === "thesis" ? "Thesis" : "Ari";
}
