/** Progress along a top-to-bottom perforation; entering midway cannot arm it. */
export function advanceTicketCut(progress: number | null, position: number): number | null {
  const next = Math.max(0, Math.min(1, position));
  if (progress === null && next > 0.15) return null;
  const furthest = Math.max(progress ?? 0, next);
  return furthest >= 0.95 ? 1 : furthest;
}
