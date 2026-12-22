import { getMakerGoal } from "@/lib/services/communityGoal.service";
import { isSelfHostedImageUrl } from "@/lib/r2-public-url";
import { slickPanelClass } from "../cardFinish";
import ItemPicture from "../shop/ItemPicture";
import GoalBar from "./GoalBar";
import { hoursAndMinutes, timeLeft, wholeHours } from "./goalText";

export default async function GoalCard({
  userId,
  itemId,
  className = "",
}: {
  userId: string;
  itemId?: string;
  className?: string;
}) {
  const goal = await getMakerGoal(userId, itemId);
  if (!goal || goal.state === "canceled") return null;

  const total = wholeHours(goal.totalSeconds);
  const progress = `${total} of ${goal.targetHours} hours`;
  const open = goal.state === "upcoming" || goal.state === "running";

  return (
    <section
      aria-label={goal.title}
      className={`${slickPanelClass} ${className} flex flex-col gap-4 !rounded-lg p-4 sm:flex-row sm:items-center`}
    >
      {goal.itemImageUrl && (
        <span className="relative block h-24 w-full shrink-0 sm:w-32">
          <ItemPicture
            src={goal.itemImageUrl}
            alt={goal.itemName ?? ""}
            sizes="(min-width: 640px) 128px, 100vw"
            selfHosted={isSelfHostedImageUrl(goal.itemImageUrl)}
            paddingClass="p-1"
          />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-lg leading-tight font-medium">
          {goal.title}
        </h2>
        {open ? (
          <>
            <p className="mt-1 mb-2 flex flex-wrap justify-between gap-x-4 text-sm tabular-nums">
              <span className="font-bold">{progress}</span>
              <span>{timeLeft(goal.startsOn, goal.endsOn, new Date())}</span>
            </p>
            <GoalBar
              value={total}
              max={goal.targetHours}
              label={goal.title}
              text={progress}
            />
            {goal.state === "running" && (
              <p className="mt-2 text-sm text-govuk-text-muted dark:text-white/65">
                {goal.viewerSeconds >= 60
                  ? `you added ${hoursAndMinutes(goal.viewerSeconds)}`
                  : "code on a project to add your first minutes"}
              </p>
            )}
          </>
        ) : (
          <p className="mt-1 text-sm">
            {goal.state === "reached"
              ? `Saved! We did ${total} hours together.`
              : `We did ${total} of ${goal.targetHours} hours this time. Thank you for every minute.`}
          </p>
        )}
      </div>
    </section>
  );
}
