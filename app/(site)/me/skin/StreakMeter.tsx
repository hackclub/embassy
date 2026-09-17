export default function StreakMeter({
  linked,
  days,
  streak,
}: {
  linked: boolean;
  days: boolean[] | null;
  streak: number | null;
}) {
  const known = linked && days !== null && streak !== null;
  const cells = known ? days! : Array(7).fill(false);
  const readout = known ? String(streak) : "--";

  return (
    <div className="min-w-0 border-t border-black/25 pt-4">
      <dt className="sr-only">Day streak</dt>
      <dd>
        <span className="block text-4xl font-bold leading-none tabular-nums break-words sm:text-5xl">
          {readout}
        </span>
        <span aria-hidden="true" className="mt-2 block text-base leading-snug">
          Day streak
        </span>
        <span
          className="mt-3 flex w-fit gap-1"
          role="img"
          aria-label={
            known
              ? `${days!.filter(Boolean).length} of the last 7 days over an hour`
              : "Daily activity unavailable"
          }
        >
          {cells.map((hit, i) => (
            <span
              key={i}
              aria-hidden="true"
              className={`h-3 w-3 ${hit ? "bg-[#00703c]" : "border border-black/30 bg-black/5"}`}
            />
          ))}
        </span>
        {!linked ? (
          <span className="mt-2 block text-sm leading-relaxed text-[#505a5f]">
            Link Hackatime to track streaks.
          </span>
        ) : !known ? (
          <span className="mt-2 block text-sm leading-relaxed text-[#505a5f]">
            Syncing from Hackatime…
          </span>
        ) : null}
      </dd>
    </div>
  );
}
