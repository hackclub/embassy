import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents, type BudgetSummary } from "@/lib/budget";
import { categoryMeta } from "./categoryMeta";

const radius = 52;
const circumference = 2 * Math.PI * radius;

export default function CategoryCard({ summary, className }: { summary: BudgetSummary; className?: string }) {
  const slices = [
    { key: "FULFILLMENT" as const, cents: summary.fulfillmentSpentCents },
    { key: "EXTERNAL" as const, cents: summary.externalSpentCents },
    { key: "FINE" as const, cents: summary.finesCents },
    { key: "TRANSFER" as const, cents: summary.transfersOutCents },
    { key: "OTHER" as const, cents: summary.otherSpentCents },
  ].filter((slice) => slice.cents > 0);
  const total = slices.reduce((sum, slice) => sum + slice.cents, 0);

  let offset = 0;
  const arcs = slices.map((slice) => {
    const length = (slice.cents / total) * circumference;
    const arc = { ...slice, length, offset };
    offset += length;
    return arc;
  });

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="font-departure text-base text-amber-500">money out</CardTitle>
        <CardDescription>Everything that left the account, by category. Removed entries are not counted.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-6 sm:flex-row lg:flex-col xl:flex-row">
        <div className="relative size-40 shrink-0">
          <svg viewBox="0 0 128 128" className="size-full -rotate-90" role="img" aria-label="Spending by category">
            <circle cx="64" cy="64" r={radius} fill="none" className="stroke-muted" strokeWidth="14" />
            {arcs.map((arc) => (
              <circle
                key={arc.key}
                cx="64"
                cy="64"
                r={radius}
                fill="none"
                className={categoryMeta[arc.key].stroke}
                strokeWidth="14"
                strokeDasharray={`${Math.max(0, arc.length - 1.5)} ${circumference}`}
                strokeDashoffset={-arc.offset}
              />
            ))}
          </svg>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="font-departure text-lg tabular-nums">{formatCents(total)}</p>
              <p className="font-departure text-[10px] uppercase tracking-widest text-muted-foreground">total out</p>
            </div>
          </div>
        </div>
        <ul className="w-full space-y-2.5 text-sm">
          {slices.length === 0 && <li className="text-muted-foreground">Nothing spent yet. Sync HCB to pull transactions.</li>}
          {slices.map((slice) => (
            <li key={slice.key} className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className={`size-2.5 rounded-sm ${categoryMeta[slice.key].dot}`} />
                {categoryMeta[slice.key].label}
              </span>
              <span className="font-departure tabular-nums">
                {formatCents(slice.cents)}
                <span className="ml-2 text-xs text-muted-foreground">{Math.round((slice.cents / total) * 100)}%</span>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
