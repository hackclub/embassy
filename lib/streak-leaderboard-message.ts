import { escapeMrkdwn, type SlackMessage } from "@/lib/slack";
import type { StreakLeaderboardEntry } from "@/lib/services/streak-leaderboard.service";

const medalEmoji = [
  ":first_place_medal:",
  ":second_place_medal:",
  ":third_place_medal:",
];

// the daily post sent to the invite channel when a UTC day ends; matches the
// format the leaderboard page shows, with medals for the podium.
export function buildDailyLeaderboardMessage(
  entries: readonly StreakLeaderboardEntry[],
): SlackMessage {
  const lines = entries.map((entry, index) => {
    const badge = medalEmoji[index] ?? `${entry.rank}.`;
    return `${badge} ${escapeMrkdwn(entry.name)} — ${entry.current} days`;
  });
  const text = [
    "Daily Streak Leaderboard!!",
    "Thanks for feeding me!",
    "",
    ...lines,
  ].join("\n");
  return {
    text,
    blocks: [{ type: "section", text: { type: "mrkdwn", text } }],
  };
}
