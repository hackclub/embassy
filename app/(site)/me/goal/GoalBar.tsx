const dither =
  "repeating-conic-gradient(currentColor 0 25%, transparent 0 50%) 0 0 / 4px 4px";

export default function GoalBar({
  value,
  max,
  label,
  text,
}: {
  value: number;
  max: number;
  label: string;
  text: string;
}) {
  const percent = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      aria-valuetext={text}
      className="h-4 overflow-hidden rounded-[3px] border border-black/25 p-px dark:border-white/30"
    >
      <div className="flex h-full" style={{ width: `${percent}%` }}>
        <span className="min-w-0 flex-1 bg-current" />
        {percent > 0 && percent < 100 && (
          <span className="w-3 shrink-0" style={{ background: dither }} />
        )}
      </div>
    </div>
  );
}
