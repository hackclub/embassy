import { personaCopy } from "./personaCopy";
import { formatCount, pluralize } from "./wrappedFormat";
import type { WrappedStats } from "./wrappedStats";

export type ShareHighlight = { label: string; value: string };

export const shareImageSize = { width: 1200, height: 630 };

export function shareHighlights(stats: WrappedStats): ShareHighlight[] {
  const highlights: ShareHighlight[] = [
    { label: stats.loggedHours === 1 ? "hour coded" : "hours coded", value: formatCount(stats.loggedHours) },
    { label: stats.ships.projects === 1 ? "project shipped" : "projects shipped", value: formatCount(stats.ships.projects) },
    { label: "day streak", value: formatCount(stats.longestStreak) },
    { label: "stamps earned", value: formatCount(stats.stampsEarned) }
  ];
  return highlights.filter((highlight) => highlight.value !== "0");
}

export function shareTitle(ownerName: string | null): string {
  return ownerName ? `${ownerName}'s 2026 wrapped` : "a maker's 2026 wrapped";
}

export function shareDescription(stats: WrappedStats): string {
  const parts = [personaCopy[stats.persona].title];
  if (stats.loggedHours > 0) parts.push(`${pluralize(stats.loggedHours, "hour")} coded`);
  if (stats.topPercent !== null) parts.push(`top ${stats.topPercent}% of makers`);
  if (stats.ships.projects > 0) parts.push(`${pluralize(stats.ships.projects, "project")} shipped`);
  if (stats.longestStreak > 1) parts.push(`${stats.longestStreak}-day streak`);
  return parts.join(" · ");
}
