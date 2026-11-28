import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents, formatPercent, type BudgetSummary } from "@/lib/budget";

type Rates = {
  incomePerHourCents: number;
  payoutPerHourCents: number;
  externalPerHourCents: number;
  savingsPerHourCents: number;
};

type Segment = { label: string; cents: number; fill: string };

function Row({
  label,
  rateCents,
  budgetCents,
  segments,
  note,
  overIsGood = false,
}: {
  label: string;
  rateCents: number;
  budgetCents: number;
  segments: Segment[];
  note: string;
  overIsGood?: boolean;
}) {
  const usedCents = segments.reduce((sum, segment) => sum + segment.cents, 0);
  const over = !overIsGood && usedCents > budgetCents;
  const scale = Math.max(budgetCents, usedCents, 1);
  const visible = segments.filter((segment) => segment.cents > 0);

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-baseline gap-2">
          <span className="font-medium">{label}</span>
          <span className="font-departure text-xs text-muted-foreground">{formatCents(rateCents)}/h</span>
        </div>
        <span className={`font-departure text-sm tabular-nums ${over ? "text-rose-500" : ""}`}>
          {formatCents(usedCents)} <span className="text-muted-foreground">/ {formatCents(budgetCents)}</span>
        </span>
      </div>
      <div className="relative flex h-3 overflow-hidden rounded-sm bg-muted">
        {visible.map((segment) => (
          <div
            key={segment.label}
            title={`${segment.label}: ${formatCents(segment.cents)}`}
            className={`dither-fill h-full ${over ? "bg-rose-500" : segment.fill}`}
            style={{ width: `${Math.max(0.75, (segment.cents / scale) * 100)}%` }}
          />
        ))}
        {usedCents > budgetCents && (
          <div aria-hidden="true" className="absolute inset-y-0 w-px bg-foreground" style={{ left: `${(budgetCents / scale) * 100}%` }} />
        )}
      </div>
      {visible.length > 1 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {visible.map((segment) => (
            <span key={segment.label} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`size-2 rounded-sm ${segment.fill}`} />
              {segment.label} <span className="font-departure tabular-nums text-foreground">{formatCents(segment.cents)}</span>
            </span>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {formatPercent(budgetCents > 0 ? usedCents / budgetCents : 0)} {note}
        {over && ` · ${formatCents(usedCents - budgetCents)} over`}
      </p>
    </div>
  );
}

export default function AllocationCard({
  summary,
  rates,
  className,
}: {
  summary: BudgetSummary;
  rates: Rates;
  className?: string;
}) {
  const split = [
    { label: "payouts", cents: rates.payoutPerHourCents, fill: "bg-sky-500" },
    { label: "external", cents: rates.externalPerHourCents, fill: "bg-violet-500" },
    { label: "savings", cents: rates.savingsPerHourCents, fill: "bg-emerald-500" },
  ];

  return (
    <Card className={`min-w-0 ${className ?? ""}`}>
      <CardHeader>
        <CardTitle className="font-departure text-base text-amber-500">where every hour goes</CardTitle>
        <CardDescription>
          Each hour shipped to Unified brings in {formatCents(rates.incomePerHourCents)}. This is how it is split and how much of each
          slice is already spoken for.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div>
          <div className="flex h-6 gap-0.5 overflow-hidden rounded-md">
            {split.map((slice) => (
              <div
                key={slice.label}
                title={`${slice.label}: ${formatCents(slice.cents)}/h`}
                className={`dither-fill ${slice.fill}`}
                style={{ width: `${(slice.cents / rates.incomePerHourCents) * 100}%` }}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-departure text-[11px] uppercase tracking-wider text-muted-foreground">
            {split.map((slice) => (
              <span key={slice.label} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={`size-2 rounded-sm ${slice.fill}`} />
                {slice.label} <span className="text-foreground">{formatCents(slice.cents)}</span>
              </span>
            ))}
          </div>
        </div>

        <Row
          label="Payouts to makers"
          rateCents={rates.payoutPerHourCents}
          budgetCents={summary.payoutBudgetCents}
          segments={[
            { label: "paid", cents: summary.payoutsPaidCents, fill: "bg-sky-500" },
            { label: "waiting in fulfillment", cents: summary.fulfillmentPendingCents, fill: "bg-sky-300" },
            { label: "unspent stamps", cents: summary.walletCents, fill: "bg-cyan-700" },
          ]}
          note={
            summary.zineHours > 0
              ? `of the payout budget is paid or owed. zine bonus: ${summary.zineHours.toFixed(1)}h at the higher rate, ${formatCents(summary.zineExtraCents)} extra`
              : "of the payout budget is paid or owed"
          }
        />
        <Row
          label="External expenses"
          rateCents={rates.externalPerHourCents}
          budgetCents={summary.externalBudgetCents}
          segments={[{ label: "spent", cents: summary.externalSpentCents, fill: "bg-violet-500" }]}
          note="spent"
        />
        <Row
          label="Savings"
          rateCents={rates.savingsPerHourCents}
          budgetCents={summary.savingsTargetCents}
          segments={[{ label: "kept", cents: Math.max(0, summary.projectedSavingsCents), fill: "bg-emerald-500" }]}
          overIsGood
          note={
            summary.finesCents > 0
              ? `kept after ${formatCents(summary.finesCents)} in fines`
              : "kept, assuming the payout and external slices get used"
          }
        />
      </CardContent>
    </Card>
  );
}
