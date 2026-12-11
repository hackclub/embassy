import type { WrappedStats } from "./wrappedStats";

export type PosterStat = { value: string; label: string };

function entry(value: number, singular: string, plural: string, text = String(value)): PosterStat | null {
  if (value <= 0) return null;
  return { value: text, label: value === 1 ? singular : plural };
}

export function posterStats(stats: WrappedStats, limit = 6): PosterStat[] {
  const candidates = [
    entry(stats.loggedHours, "hour logged", "hours logged", stats.loggedHours.toLocaleString("en-US")),
    entry(stats.activeDays, "active day", "active days", stats.activeDays.toLocaleString("en-US")),
    entry(stats.longestStreak, "day streak", "day streak"),
    entry(stats.ships.approved, "project shipped", "projects shipped"),
    entry(stats.journalEntries, "journal entry", "journal entries"),
    entry(stats.stampsEarned, "stamp earned", "stamps earned", stats.stampsEarned.toLocaleString("en-US")),
    entry(stats.votes, "vote cast", "votes cast"),
    entry(stats.referrals, "friend brought in", "friends brought in"),
    entry(stats.projectsStarted, "project started", "projects started")
  ];
  return candidates.filter((candidate): candidate is PosterStat => candidate !== null).slice(0, limit);
}
