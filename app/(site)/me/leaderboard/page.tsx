import { getCurrentUserWithRole } from "@/lib/org";
import MeTabs from "../MeTabs";
import { getStreakLeaderboard, type StreakLeaderboardEntry } from "@/lib/services/streak-leaderboard.service";
import { getLatestPublished } from "@/lib/services/raffle.service";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import { avatarProxyUrl } from "@/lib/avatar";
import LeaderboardAvatar from "./LeaderboardAvatar";

function Row({
  entry,
}: {
  entry: StreakLeaderboardEntry;
}) {
  return (
    <li className="flex items-center gap-3 px-1 py-2">
      <span className="w-8 shrink-0 text-center font-inconsolata text-sm tabular-nums text-govuk-text-muted">
        {entry.rank}
      </span>
      <LeaderboardAvatar
        name={entry.name}
        src={entry.image ? avatarProxyUrl(entry.userId, entry.image) : null}
      />
      <span className="min-w-0 flex-1 truncate text-sm font-bold text-govuk-black">
        {entry.name}
      </span>
    </li>
  );
}

export default async function LeaderboardPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [entries, latestWinner] = await Promise.all([
    getStreakLeaderboard(),
    getLatestPublished(),
  ]);
  const you = entries.find((e) => e.userId === user.id);

  let winnerStreak: number | null = null;
  if (latestWinner?.winnerId && Array.isArray(latestWinner.entries)) {
    for (const record of latestWinner.entries) {
      if (
        typeof record === "object" &&
        record !== null &&
        (record as { userId?: unknown }).userId === latestWinner.winnerId &&
        typeof (record as { streak?: unknown }).streak === "number"
      ) {
        winnerStreak = (record as { streak: number }).streak;
        break;
      }
    }
  }

  return (
    <>
      <MeTabs tone="cream" />
      <div className="mb-6">
        <h1 className="font-hc text-3xl leading-tight text-govuk-black sm:text-4xl">
          Leaderboard
        </h1>
        <p className="mt-2 text-sm text-govuk-text-muted">
          Journal at least {STREAK_DAY_SECONDS / 3600}h a day to keep your streak
          alive. Consecutive days, most recent first.
        </p>
      </div>

      {latestWinner && latestWinner.publishedAt && (
        <div className="mb-6">
          <p className="text-sm text-govuk-black">
            <span className="text-govuk-text-muted">Raffle winner · </span>
            <strong>{latestWinner.winnerName}</strong>
          </p>
          <p className="mt-1 font-inconsolata text-xs tabular-nums text-govuk-text-muted">
            {winnerStreak === 0 ? (
              <>no active streak</>
            ) : (
              <>{latestWinner.winnerTickets}-day streak</>
            )}
            {" · "}
            {latestWinner.publishedAt.toLocaleDateString("en-US", {
              year: "numeric",
              month: "short",
              day: "numeric",
            })}
          </p>
        </div>
      )}

      {you && you.current > 0 ? (
        <p className="mb-6 font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-green">
          {`You're on a ${you.current} day streak · best ${you.longest}`}
        </p>
      ) : (
        <p className="mb-6 font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-text-muted">
          You have no active streak
        </p>
      )}

      {entries.length === 0 ? (
        <div className="mb-6 border-l-4 border-govuk-grey-4 bg-govuk-grey-1 px-4 py-5">
          <p className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-govuk-black">
            Nobody has started a streak yet
          </p>
          <p className="mt-1 max-w-prose text-sm text-govuk-black">
            A streak is {STREAK_DAY_SECONDS / 3600}h or more journalled on a day,
            counted back from the most recent one. Break a day and the count
            starts again from zero.
          </p>
          <p className="mt-3 max-w-prose text-sm text-govuk-black">
            <a
              href="/me/journal"
              className="font-bold text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
            >
              Journal your first entry
            </a>
          </p>
        </div>
      ) : (
        <ol role="list" className="mb-10 list-none">
          {entries.map((entry) => (
            <Row key={entry.userId} entry={entry} />
          ))}
        </ol>
      )}
    </>
  );
}
