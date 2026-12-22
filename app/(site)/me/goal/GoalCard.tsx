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

  const targets = [
    {
      verb: "logged",
      total: wholeHours(goal.totalSeconds),
      target: goal.targetHours,
    },
  ];
  if (goal.targetShippedHours !== null) {
    targets.push({
      verb: "shipped",
      total: wholeHours(goal.shippedSeconds),
      target: goal.targetShippedHours,
    });
  }
  const added = [
    goal.viewerSeconds >= 60 && `logged ${hoursAndMinutes(goal.viewerSeconds)}`,
    goal.viewerShippedSeconds >= 60 &&
      `shipped ${hoursAndMinutes(goal.viewerShippedSeconds)}`,
  ].filter(Boolean);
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
            <p className="mt-1 text-sm tabular-nums">
              {timeLeft(goal.startsOn, goal.endsOn, new Date())}
            </p>
            {targets.map(({ verb, total, target }) => {
              const progress = `${total} of ${target} hours ${verb}`;
              return (
                <div key={verb} className="mt-3">
                  <p className="mb-1.5 text-sm font-bold tabular-nums">
                    {progress}
                  </p>
                  <GoalBar
                    value={total}
                    max={target}
                    label={`${goal.title}: hours ${verb}`}
                    text={progress}
                  />
                </div>
              );
            })}
            {goal.locksItem && goal.itemName && (
              <p className="mt-3 text-sm font-medium">
                Nobody can buy {goal.itemName} until we get there.
              </p>
            )}
            {goal.state === "running" && (
              <p className="mt-2 text-sm text-govuk-text-muted dark:text-white/65">
                {added.length > 0
                  ? `you ${added.join(" and ")}`
                  : "code on a project to add your first minutes"}
              </p>
            )}
          </>
        ) : (
          <p className="mt-1 text-sm">
            {goal.state === "reached"
              ? `Saved! Together we ${targets.map(({ verb, total }) => `${verb} ${total} hours`).join(" and ")}.`
              : `We ${targets.map(({ verb, total, target }) => `${verb} ${total} of ${target} hours`).join(" and ")} this time. Thank you for every minute.`}
          </p>
        )}
      </div>
    </section>
  );
}
