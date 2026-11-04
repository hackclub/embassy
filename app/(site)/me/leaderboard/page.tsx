import { unstable_cache } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import { fetchClaimedDaySeconds, getLinkedAccount } from "@/lib/hackatime";
import { hasJournalDay } from "@/lib/hackatime-days";
import { prisma } from "@/lib/prisma";
import {
  getStreakLeaderboard,
  type StreakLeaderboardEntry,
} from "@/lib/services/streak-leaderboard.service";
import { getLatestPublished } from "@/lib/services/raffle.service";
import { STREAK_DAY_SECONDS, dayKeyUTC } from "@/lib/daily-streak";
import { journalPrompt } from "@/lib/streak-progress";
import { LEADERBOARD_TAG } from "@/lib/constants";
import { avatarProxyUrl } from "@/lib/avatar";
import LeaderboardAvatar from "./LeaderboardAvatar";
import BuyFreezeButton from "./BuyFreezeButton";
import {
  STREAK_FREEZE_COST,
  activeFreezeSet,
  ensureFreeFreeze,
} from "@/lib/services/streak-freeze.service";
import { getBalance } from "@/lib/services/credits.service";
import MeTabs from "../MeTabs";

const getCachedLeaderboard = unstable_cache(
  getStreakLeaderboard,
  ["streak-leaderboard"],
  { tags: [LEADERBOARD_TAG], revalidate: 300 },
);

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
        isYou
          ? "bg-gradient-to-br from-govuk-grey-2/45 to-govuk-grey-2/20 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_8px_rgba(11,12,12,0.08)]"
          : ""
      }`}
    >
      <span className="w-8 shrink-0 text-center font-inconsolata text-sm tabular-nums text-govuk-text-muted">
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
        <span className="min-w-0 truncate font-pixel-hackers text-sm font-normal leading-tight text-govuk-black">
          {entry.name}
        </span>
        {entry.freezeActive && (
          <span
            role="img"
            aria-label="streak freeze active"
            className="shrink-0 text-xs"
          >
            ❄️
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-baseline justify-end gap-1 font-inconsolata tabular-nums">
        <span className="text-lg font-bold text-govuk-black">
          {entry.current}
        </span>
        <span className="w-8 text-left text-[11px] text-govuk-text-muted">
          {entry.current === 1 ? "day" : "days"}
        </span>
      </div>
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

  const todayKey = dayKeyUTC(new Date());
  let todaySeconds: number | null = null;
  let journaledToday = false;
  if (linked) {
    const claims = await prisma.projectHackatimeClaim.findMany({
      where: { userId: user.id },
      select: { name: true },
    });
    [todaySeconds, journaledToday] = await Promise.all([
      fetchClaimedDaySeconds(
        linked.accessToken,
        claims.map((claim) => claim.name),
        todayKey,
      ),
      hasJournalDay(user.id, todayKey),
    ]);
  }
  const promptLabel = journalPrompt(todaySeconds, journaledToday);

  return (
    <>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-hc text-3xl leading-tight text-govuk-black sm:text-4xl">
            Leaderboard
          </h1>
        </div>
        <BuyFreezeButton
          cost={STREAK_FREEZE_COST}
          hasFreeze={frozen.has(user.id)}
          balance={balance}
        />
      </div>

      <MeTabs tone="cream" />

      {promptLabel && (
        <div className="mb-6 border-l-4 border-govuk-blue bg-govuk-blue/[0.06] px-4 py-3">
          <p className="max-w-prose text-sm text-govuk-black">
            {promptLabel}{" "}
            <a
              href="/me/journal"
              className="font-bold text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
            >
              Journal today
            </a>{" "}
            to get your streak registered.
          </p>
        </div>
      )}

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
    </>
  );
}
