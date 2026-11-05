import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { budgetRates, formatCents, type BudgetSummary } from "@/lib/budget";

function Line({ label, cents, sign, strong = false }: { label: string; cents: number; sign?: "-"; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? "border-t border-border pt-3" : ""}`}>
      <span className={strong ? "font-medium" : "text-muted-foreground"}>{label}</span>
      <span
        className={`shrink-0 font-departure tabular-nums ${strong ? (cents < 0 ? "text-rose-500" : "text-emerald-500") : ""}`}
      >
        {sign && cents > 0 ? `−${formatCents(cents)}` : formatCents(cents)}
      </span>
    </div>
  );
}

function PerHour({
  label,
  actualCents,
  planCents,
  higherIsGood = false,
}: {
  label: string;
  actualCents: number;
  planCents: number;
  higherIsGood?: boolean;
}) {
  const over = !higherIsGood && actualCents > planCents;
  return (
    <div className="min-w-0 rounded-lg bg-muted/60 p-3">
      <p className="truncate font-departure text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className={`mt-1 font-departure text-lg tabular-nums ${over ? "text-rose-500" : ""}`}>{formatCents(Math.round(actualCents))}</p>
      <p className="text-xs text-muted-foreground">plan {formatCents(planCents)}</p>
    </div>
  );
}

export default function CashPositionCard({
  summary,
  balanceCents,
  walletHolders,
  className,
}: {
  summary: BudgetSummary;
  balanceCents: number | null;
  walletHolders: number;
  className?: string;
}) {
  const owedToMakersCents = summary.fulfillmentPendingCents + summary.walletCents;
  const externalReservedCents = Math.max(0, summary.externalHeadroomCents);
  const hours = summary.shippedHours;
  const perHour = (cents: number) => (hours > 0 ? cents / hours : 0);

  return (
    <Card className={`min-w-0 ${className ?? ""}`}>
      <CardHeader>
        <CardTitle className="font-departure text-base text-amber-500">cash position</CardTitle>
        <CardDescription>What the HCB balance still has to cover, and what is free after that.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {balanceCents == null ? (
          <p className="text-sm text-muted-foreground">Connect HCB and sync to see the balance against what is owed.</p>
        ) : (
          <div className="space-y-2.5 text-sm">
            <Line label="HCB balance" cents={balanceCents} />
            <Line label="Waiting in fulfillment" cents={summary.fulfillmentPendingCents} sign="-" />
            <Line
              label={`Credits in ${walletHolders} wallet${walletHolders === 1 ? "" : "s"}`}
              cents={summary.walletCents}
              sign="-"
            />
            <Line label="External budget not yet spent" cents={externalReservedCents} sign="-" />
            <Line label="Free after obligations" cents={balanceCents - owedToMakersCents - externalReservedCents} strong />
          </div>
        )}
        <div>
          <p className="mb-2 text-xs text-muted-foreground">Actual per shipped hour</p>
          <div className="grid grid-cols-3 gap-2">
            <PerHour label="income in" actualCents={perHour(summary.receivedIncomeCents)} planCents={budgetRates.incomePerHourCents} higherIsGood />
            <PerHour label="payouts" actualCents={perHour(summary.payoutsCommittedCents)} planCents={budgetRates.payoutPerHourCents} />
            <PerHour label="external" actualCents={perHour(summary.externalSpentCents)} planCents={budgetRates.externalPerHourCents} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
