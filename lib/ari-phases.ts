export const ARI_PENDING_PHASES: ReadonlySet<string> = new Set([
  "processing",
  "fraud_review",
  "review",
  "under_review",
  "second_pass",
]);

export function isAriShipUpdatable(
  ariSubmissionId: string | null,
  ariPhase: string | null,
): boolean {
  if (!ariSubmissionId) return false;
  return ariPhase == null || ARI_PENDING_PHASES.has(ariPhase);
}
