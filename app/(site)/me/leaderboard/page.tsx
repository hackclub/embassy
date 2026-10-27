import { unstable_cache } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import { getLinkedAccount } from "@/lib/hackatime";
import {
  getStreakLeaderboard,
  type StreakLeaderboardEntry,
} from "@/lib/services/streak-leaderboard.service";
import { getLatestPublished } from "@/lib/services/raffle.service";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import { streakDaysLabel } from "@/lib/streak-progress";
import { LEADERBOARD_TAG } from "@/lib/constants";
import { avatarProxyUrl } from "@/lib/avatar";
import LeaderboardAvatar from "./LeaderboardAvatar";
import MeTabs from "../MeTabs";

const getCachedLeaderboard = unstable_cache(
  getStreakLeaderboard,
  ["streak-leaderboard"],
  { tags: [LEADERBOARD_TAG], revalidate: 300 },
);

function hoursLabel(seconds: number): string {
  const hours = Math.floor((Number.isFinite(seconds) ? seconds : 0) / 3600);
  return `${hours}h`;
}

function Row({
  entry,
  isYou,
}: {
  entry: StreakLeaderboardEntry;
  isYou: boolean;
}) {
  return (
    <li
      className={`flex items-center gap-3 rounded-lg px-2 py-2.5 ${
        isYou ? "bg-govuk-blue/[0.06] ring-1 ring-govuk-blue/25" : ""
      }`}
    >
      <span className="w-8 shrink-0 text-center font-inconsolata text-sm tabular-nums text-govuk-text-muted">
        {entry.rank}
      </span>
      <LeaderboardAvatar
        name={entry.name}
        src={entry.image ? avatarProxyUrl(entry.userId, entry.image) : null}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-govuk-black">
          {entry.name}
          {isYou && (
            <span className="ml-2 font-inconsolata text-[10px] font-bold uppercase tracking-[0.12em] text-govuk-blue">
              you
            </span>
          )}
        </p>
        <p className="mt-0.5 font-inconsolata text-[11px] tabular-nums text-govuk-text-muted">
          best {streakDaysLabel(entry.longest)} ·{" "}
          {hoursLabel(entry.totalSeconds)} logged
        </p>
      </div>
      <div className="shrink-0 text-right">
        <span className="font-inconsolata text-lg font-bold tabular-nums text-govuk-black">
          {entry.current}
        </span>
        <span className="ml-1 font-inconsolata text-[11px] text-govuk-text-muted">
          {entry.current === 1 ? "day" : "days"}
        </span>
      </div>
    </li>
  );
}

export default async function LeaderboardPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [entries, latestWinner, linked] = await Promise.all([
    getCachedLeaderboard(),
    getLatestPublished(),
    getLinkedAccount(user.id),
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
            No live streaks right now
          </p>
          <p className="mt-1 max-w-prose text-sm text-govuk-black">
            A streak is {STREAK_DAY_SECONDS / 3600}h or more across your linked
            Hackatime projects in a day, with a journal entry for that day,
            counted back from the most recent one. Break a day and the count
            starts again from zero.
          </p>
          <p className="mt-3 max-w-prose text-sm text-govuk-black">
            {linked ? (
              "Nothing counts yet. Your claimed Hackatime projects need an hour and a journal entry in the same UTC day."
            ) : (
              <a
                href="/api/hackatime/authorize"
                className="font-bold text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
              >
                Link Hackatime
              </a>
            )}
          </p>
        </div>
      ) : (
        <ol role="list" className="mb-3 list-none">
          {entries.map((entry) => (
            <Row
              key={entry.userId}
              entry={entry}
              isYou={entry.userId === user.id}
            />
          ))}
        </ol>
      )}

      <p className="mb-10 max-w-prose font-inconsolata text-xs text-govuk-text-muted">
        Only live streaks are ranked. Miss a UTC day and you drop off the board
        until you start a new one. Refreshes every five minutes.
      </p>
    </>
  );
}
