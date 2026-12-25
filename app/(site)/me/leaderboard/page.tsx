import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import { getLinkedAccount } from "@/lib/hackatime";
import {
  getStreakLeaderboard,
  type StreakLeaderboardEntry,
} from "@/lib/services/streak-leaderboard.service";
import { getLatestPublished } from "@/lib/services/raffle.service";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import { LEADERBOARD_TAG } from "@/lib/constants";
import { avatarProxyUrl } from "@/lib/avatar";
import LeaderboardAvatar from "./LeaderboardAvatar";
import FreezeIcon from "@/app/components/badges/FreezeIcon";
import BuyFreezeButton from "./BuyFreezeButton";
import TodayProgress from "./TodayProgress";
import {
  STREAK_FREEZE_COST,
  activeFreezeSet,
  ensureFreeFreeze,
} from "@/lib/services/streak-freeze.service";
import { getBalance } from "@/lib/services/credits.service";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import { slickPanelClass, slickPillClass } from "../cardFinish";

const getCachedLeaderboard = unstable_cache(
  getStreakLeaderboard,
  ["streak-leaderboard"],
  { tags: [LEADERBOARD_TAG], revalidate: 300 },
);

const rankTints = [
  "bg-[#c9a227]/20 text-[#7a5f0a] dark:bg-[#e0b93a]/20 dark:text-[#e8cf73]",
  "bg-[#9aa0a6]/25 text-[#555b61] dark:bg-[#b8bec4]/15 dark:text-[#c4c9ce]",
  "bg-[#b36b3a]/20 text-[#7d4519] dark:bg-[#c98050]/20 dark:text-[#d9a177]",
];

function Row({
  entry,
  isYou,
}: {
  entry: StreakLeaderboardEntry;
  isYou: boolean;
}) {
  const tint = rankTints[entry.rank - 1];
  return (
    <li
      className={`${slickPanelClass} flex items-center gap-3 px-4 py-3 transition-shadow hover:shadow-[0_6px_18px_rgba(0,0,0,0.08)] dark:hover:shadow-[0_6px_18px_rgba(0,0,0,0.45)] ${
        isYou ? "ring-2 ring-govuk-black/20 dark:ring-white/25" : ""
      }`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums ${
          tint ?? "text-govuk-text-muted"
        }`}
      >
        {entry.rank}
      </span>
      <LeaderboardAvatar
        name={entry.name}
        src={
          entry.image
            ? avatarProxyUrl(entry.slackId ?? entry.userId, entry.image)
            : null
        }
      />
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="min-w-0 truncate text-sm font-medium text-govuk-black dark:text-white">
          {entry.name}
        </span>
        {isYou && (
          <span className="shrink-0 rounded-full bg-black/[0.08] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-govuk-black dark:bg-white/[0.14] dark:text-white">
            you
          </span>
        )}
        {entry.freezeActive && (
          <span
            role="img"
            aria-label="streak freeze active"
            className="shrink-0"
          >
            <FreezeIcon className="h-5.5 w-[19px]" />
          </span>
        )}
      </div>
      <span className="shrink-0 text-sm tabular-nums text-govuk-black dark:text-white">
        <span className="font-semibold">{entry.current}</span>{" "}
        <span className="text-govuk-text-muted">
          {entry.current === 1 ? "day" : "days"}
        </span>
      </span>
    </li>
  );
}

export default async function LeaderboardPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  await ensureFreeFreeze(user.id);

  const [entries, latestWinner, linked, balance] = await Promise.all([
    getCachedLeaderboard(),
    getLatestPublished(),
    getLinkedAccount(user.id),
    getBalance(user.id),
  ]);
  const frozen = await activeFreezeSet([user.id]);

  return (
    <>
      <MeHeader title="Leaderboard" subtitle="longest live streaks right now">
        <BuyFreezeButton
          cost={STREAK_FREEZE_COST}
          hasFreeze={frozen.has(user.id)}
          balance={balance}
        />
      </MeHeader>

      <MeNav />

      {linked && (
        <Suspense fallback={null}>
          <TodayProgress userId={user.id} accessToken={linked.accessToken} />
        </Suspense>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-start">
        {entries.length === 0 ? (
          <section className={`${slickPanelClass} p-6`}>
            <h2 className="text-base font-medium leading-tight">
              No live streaks right now
            </h2>
            <p className="mt-2 max-w-prose text-sm">
              a streak is {STREAK_DAY_SECONDS / 3600}h or more across your
              linked Hackatime projects in a day, counted back from the most
              recent one. miss a day and it starts again from zero.
            </p>
            <p className="mt-3 max-w-prose text-sm">
              {linked ? (
                "nothing counts yet. your claimed Hackatime projects need an hour in the same UTC day."
              ) : (
                <a
                  href="/api/hackatime/authorize"
                  className="font-medium underline underline-offset-4"
                >
                  Link Hackatime
                </a>
              )}
            </p>
          </section>
        ) : (
          <section aria-label="Streak leaderboard">
            <ol role="list" className="flex list-none flex-col gap-2">
              {entries.map((entry) => (
                <Row
                  key={entry.userId}
                  entry={entry}
                  isYou={entry.userId === user.id}
                />
              ))}
            </ol>
          </section>
        )}

        {latestWinner && latestWinner.publishedAt && (
          <aside className={`${slickPanelClass} p-5`}>
            <span className={`${slickPillClass} inline-block`}>
              raffle winner
            </span>
            <p className="mt-3 text-base font-medium leading-tight">
              {latestWinner.winnerName}
            </p>
            <p className="mt-1 text-xs tabular-nums text-govuk-text-muted">
              {latestWinner.winnerTickets}-day streak
              {" · "}
              {latestWinner.publishedAt.toLocaleDateString("en-US", {
                year: "numeric",
                month: "short",
                day: "numeric",
              })}
            </p>
          </aside>
        )}
      </div>
    </>
  );
}
