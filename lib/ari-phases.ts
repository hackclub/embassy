/**
 * Which Ari phases a ship can still be corrected in.
 *
 * Shared deliberately: the server refuses to re-send a decided ship (lib/ari.ts)
 * and the project card decides whether to offer the button that triggers it.
 * Keeping one list means the button can never appear for a ship the server
 * would reject, which would just be a dead control.
 *
 * Kept dependency-free and free of secrets so client components can import it —
 * lib/ari.ts must not be imported there.
 *
 * `reviewed`, `withdrawn` and `reverted` are absent on purpose: the review
 * record is final, so a maker must not be able to rewrite a ship Ari has
 * already decided.
 */
export const ARI_PENDING_PHASES: ReadonlySet<string> = new Set([
  "processing",
  "fraud_review",
  "review",
  "under_review",
  "second_pass",
]);

/**
 * True while Ari may still be sent corrected details for this ship.
 *
 * An unknown phase counts as pending: the phase is read from Ari and can be
 * absent or newer than this list knows about, and refusing an update because we
 * haven't heard of a phase would strand a maker mid-review.
 */
export function isAriShipUpdatable(
  ariSubmissionId: string | null,
  ariPhase: string | null,
): boolean {
  if (!ariSubmissionId) return false;
  return ariPhase == null || ARI_PENDING_PHASES.has(ariPhase);
}
