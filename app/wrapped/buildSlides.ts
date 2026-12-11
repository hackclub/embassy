import type { SongIntensity } from "./wrappedSong";
import type { SlideId } from "./palettes";
import type { WrappedStats } from "./wrappedStats";

export type SlideSpec = { id: SlideId; intensity: SongIntensity };

export function buildSlides(stats: WrappedStats): SlideSpec[] {
  const middle: [SlideId, boolean][] = [
    ["hours", stats.loggedHours > 0],
    ["busiestDay", stats.busiestDay !== null],
    ["months", stats.monthlyHours.length >= 2],
    ["streak", stats.longestStreak >= 2],
    ["ships", stats.ships.projects > 0 || stats.projectsStarted > 0],
    ["journal", stats.journalEntries > 0],
    ["stamps", stats.stampsEarned > 0 || stats.orders > 0],
    ["community", stats.votes > 0 || stats.referrals > 0]
  ];
  return [
    { id: "intro", intensity: "intro" },
    ...middle.filter(([, visible]) => visible).map(([id]): SlideSpec => ({ id, intensity: "groove" })),
    { id: "persona", intensity: "peak" },
    { id: "summary", intensity: "peak" }
  ];
}
