import { STREAK_DAY_SECONDS, dayKeyUTC } from "@/lib/daily-streak";
import { fetchClaimedDaySecondsCached } from "@/lib/hackatime";
import { prisma } from "@/lib/prisma";
import { streakDayView, streakWindowLabel } from "@/lib/streak-progress";
import { slickPanelClass } from "../cardFinish";

export default async function TodayProgress({
  userId,
  accessToken,
}: {
  userId: string;
  accessToken: string;
}) {
  const claims = await prisma.projectHackatimeClaim.findMany({
    where: { userId },
    select: { name: true },
  });
  const now = new Date();
  const doneSeconds = await fetchClaimedDaySecondsCached(
    accessToken,
    userId,
    claims.map((claim) => claim.name),
    dayKeyUTC(now),
  );
  if (doneSeconds === null) return null;

  const view = streakDayView(doneSeconds, now);
  const doneMinutes = Math.floor(doneSeconds / 60);
  const goalMinutes = STREAK_DAY_SECONDS / 60;

  return (
    <section
      aria-label="Today's streak progress"
      className={`${slickPanelClass} mb-6 p-4`}
    >
      <div className="flex items-baseline justify-between gap-3 text-sm tabular-nums">
        <span>
          <span className="font-semibold text-govuk-black dark:text-white">
            {doneMinutes}
          </span>{" "}
          / {goalMinutes} min today
        </span>
        <span className="text-xs text-govuk-text-muted">
          {streakWindowLabel}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Time logged today"
        aria-valuenow={view.pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${doneMinutes} of ${goalMinutes} minutes`}
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.14]"
      >
        <div
          className="h-full rounded-full bg-govuk-green"
          style={{ width: `${view.pct}%` }}
        />
      </div>
    </section>
  );
}
