import { unstable_cache } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import {
  getStreakLeaderboard,
  type StreakLeaderboardEntry,
} from "@/lib/services/streak-leaderboard.service";
import { getLatestPublished } from "@/lib/services/raffle.service";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import { LEADERBOARD_TAG } from "@/lib/constants";
import { avatarProxyUrl } from "@/lib/avatar";
import LeaderboardAvatar from "./LeaderboardAvatar";
import MeTabs from "../MeTabs";

const getCachedLeaderboard = unstable_cache(
  getStreakLeaderboard,
  ["streak-leaderboard"],
  { tags: [LEADERBOARD_TAG], revalidate: 300 },
);

function Row({ entry }: { entry: StreakLeaderboardEntry }) {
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
    getCachedLeaderboard(),
    getLatestPublished(),
  ]);

  return (
    <>
      <div className="mb-6">
        <h1 className="font-hc text-3xl leading-tight text-govuk-black sm:text-4xl">
          Leaderboard
        </h1>
        <p className="mt-2 text-sm text-govuk-text-muted">
          Log at least {STREAK_DAY_SECONDS / 3600}h across your linked Hackatime
          projects and add a journal entry that day to keep your streak alive.
          Consecutive days, most recent first.
        </p>
      </div>

      <MeTabs tone="cream" />

      {latestWinner && latestWinner.publishedAt && (
        <div className="mb-6">
          <p className="text-sm text-govuk-black">
            <span className="text-govuk-text-muted">Raffle winner · </span>
            <strong>{latestWinner.winnerName}</strong>
          </p>
          <p className="mt-1 font-inconsolata text-xs tabular-nums text-govuk-text-muted">
            {latestWinner.winnerTickets}-day streak
            {" · "}
            {latestWinner.publishedAt.toLocaleDateString("en-US", {
              year: "numeric",
              month: "short",
              day: "numeric",
            })}
          </p>
        </div>
      )}

      {entries.length === 0 ? (
        <div className="mb-6 border-l-4 border-govuk-grey-4 bg-govuk-grey-1 px-4 py-5">
          <p className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-govuk-black">
            Nobody has started a streak yet
          </p>
          <p className="mt-1 max-w-prose text-sm text-govuk-black">
            A streak is {STREAK_DAY_SECONDS / 3600}h or more across your linked
            Hackatime projects in a day, with a journal entry for that day,
            counted back from the most recent one. Break a day and the count
            starts again from zero.
          </p>
          <p className="mt-3 max-w-prose text-sm text-govuk-black">
            <a
              href="/api/hackatime/authorize"
              className="font-bold text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
            >
              Link Hackatime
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
