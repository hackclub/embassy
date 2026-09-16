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
    <div className="max-w-[420px]" role="group" aria-label="Daily streak">
      <div
        className="flex items-stretch border-2 border-black p-[3px]"
        role="img"
        aria-label={
          known
            ? `${streak} day streak, ${days!.filter(Boolean).length} of the last 7 days over an hour`
            : "Daily streak, syncing"
        }
      >
        {cells.map((hit, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={`h-[16px] flex-1 ${
              i > 0 ? "ml-[5px]" : ""
            } ${hit ? "bg-pix-yellow" : "bg-black/10 pix-dither"}`}
          />
        ))}
        <span className="flex items-center whitespace-nowrap pl-2.5 pr-1 font-inconsolata text-xs font-bold text-pix-yellow">
          {readout}
          <span className="font-normal text-black/40">
            /day streak
          </span>
        </span>
      </div>

      {!linked ? (
        <p className="mt-1.5 font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-black/45">
          &gt; link hackatime to track streaks
        </p>
      ) : !known ? (
        <p className="mt-1.5 font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-black/45">
          &gt; syncing from hackatime…
        </p>
      ) : null}
    </div>
  );
}
