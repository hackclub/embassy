import { CREDITS_PER_HOUR, MAX_REVIEWABLE_HOURS } from "@/lib/constants";

export function creditsForHours(hours: number | null): number {
  if (hours === null) return 0;
  // `hours` is Hackatime's cumulative total, written verbatim at submit time, so
  // it is upstream data rather than something we chose. Clamp to the same
  // ceiling the admin credit fields already use: an inflated value would make
  // the `creditsBalance` increment throw inside the Ari webhook transaction,
  // which rolls back the delivery receipt too and leaves Ari retrying the same
  // approval forever with no terminal state.
  return Math.floor(Math.min(Math.max(hours, 0), MAX_REVIEWABLE_HOURS) * CREDITS_PER_HOUR);
}