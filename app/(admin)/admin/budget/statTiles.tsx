import { Card, CardContent } from "@/components/ui/card";
import { formatCents, type BudgetSummary } from "@/lib/budget";

type Tone = "emerald" | "sky" | "amber" | "rose" | "violet" | "zinc";

const toneText: Record<Tone, string> = {
  emerald: "text-emerald-500",
  sky: "text-sky-500",
  amber: "text-amber-500",
  rose: "text-rose-500",
  violet: "text-violet-500",
  zinc: "text-foreground",
};

const toneFill: Record<Tone, string> = {
  emerald: "bg-emerald-500",
  sky: "bg-sky-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  violet: "bg-violet-500",
  zinc: "bg-zinc-500",
};

function Tile({
  label,
  value,
  hint,
  tone,
  meter,
}: {
  label: string;
  value: string;
  hint: string;
  tone: Tone;
  meter?: number;
}) {
  const width = meter === undefined ? null : Math.max(meter > 0 ? 2 : 0, Math.min(100, meter * 100));
  return (
    <Card className="relative min-w-0 overflow-hidden">
      <div aria-hidden="true" className="dither-mask pointer-events-none absolute inset-x-0 top-0 h-10 opacity-60" />
      <CardContent className="flex h-full min-w-0 flex-col gap-3">
        <p className="truncate font-departure text-[11px] uppercase tracking-[0.14em] text-muted-foreground" title={label}>
          {label}
        </p>
        <p
          className={`truncate font-departure text-2xl leading-none tabular-nums xl:text-xl 2xl:text-2xl ${toneText[tone]}`}
          title={value}
        >
          {value}
        </p>
        <p className="mt-auto text-xs leading-snug text-muted-foreground">{hint}</p>
        {width !== null && (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className={`h-full rounded-full ${toneFill[tone]}`} style={{ width: `${width}%` }} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function StatTiles({
  summary,
  hcbConnected,
  balanceCents,
  totalRaisedCents,
  hoursSource,
  shippedProjects,
  databaseHours,
  databaseProjects,
}: {
  summary: BudgetSummary;
  hcbConnected: boolean;
  balanceCents: number | null;
  totalRaisedCents: number | null;
  hoursSource: "Unified" | "Embassy DB";
  shippedProjects: number;
  databaseHours: number;
  databaseProjects: number;
}) {
  const hoursDrift =
    hoursSource === "Unified" && databaseProjects > 0 && Math.abs(summary.shippedHours - databaseHours) >= 0.5;
  const landedRatio = summary.expectedIncomeCents > 0 ? summary.receivedIncomeCents / summary.expectedIncomeCents : 0;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Tile
        label="hcb balance"
        value={hcbConnected && balanceCents != null ? formatCents(balanceCents) : "—"}
        hint={
          !hcbConnected
            ? "Not connected. Set HCB_ORG_SLUG."
            : totalRaisedCents == null
              ? "Press Sync now to load."
              : `${formatCents(totalRaisedCents)} received in total`
        }
        tone="zinc"
      />
      <Tile
        label="hours shipped"
        value={`${summary.shippedHours.toFixed(1)}h`}
        hint={
          hoursDrift
            ? `Embassy DB says ${databaseHours.toFixed(1)}h`
            : `${shippedProjects} project${shippedProjects === 1 ? "" : "s"} in ${hoursSource}`
        }
        tone={hoursDrift ? "amber" : "sky"}
      />
      <Tile
        label="income earned"
        value={formatCents(summary.expectedIncomeCents)}
        hint={
          !hcbConnected
            ? "Connect HCB to see what landed."
            : summary.incomeOutstandingCents > 0
              ? `${formatCents(summary.incomeOutstandingCents)} still to arrive`
              : "All of it has landed in HCB"
        }
        tone="emerald"
        meter={hcbConnected ? landedRatio : undefined}
      />
      <Tile
        label="payouts owed"
        value={formatCents(summary.payoutsCommittedCents)}
        hint={`${formatCents(summary.payoutsPaidCents + summary.fulfillmentPendingCents)} redeemed + ${formatCents(summary.walletCents)} unspent stamps. ${
          summary.payoutHeadroomCents >= 0
            ? `${formatCents(summary.payoutHeadroomCents)} of ${formatCents(summary.payoutBudgetCents)} not yet promised.`
            : `${formatCents(-summary.payoutHeadroomCents)} over ${formatCents(summary.payoutBudgetCents)}.`
        }`}
        tone={summary.payoutHeadroomCents < 0 ? "rose" : "sky"}
        meter={summary.payoutUsedRatio}
      />
      <Tile
        label="external spent"
        value={formatCents(summary.externalSpentCents)}
        hint={
          summary.externalHeadroomCents >= 0
            ? `${formatCents(summary.externalHeadroomCents)} left of ${formatCents(summary.externalBudgetCents)}`
            : `${formatCents(-summary.externalHeadroomCents)} over ${formatCents(summary.externalBudgetCents)}`
        }
        tone={summary.externalHeadroomCents < 0 ? "rose" : "violet"}
        meter={summary.externalUsedRatio}
      />
      <Tile
        label="savings"
        value={formatCents(summary.projectedSavingsCents)}
        hint={
          summary.projectedSavingsCents < summary.savingsTargetCents
            ? `${formatCents(summary.savingsTargetCents - summary.projectedSavingsCents)} short of ${formatCents(summary.savingsTargetCents)}`
            : `On target at $3.50/h`
        }
        tone={summary.projectedSavingsCents < summary.savingsTargetCents ? "amber" : "emerald"}
        meter={summary.savingsTargetCents > 0 ? Math.max(0, summary.projectedSavingsCents) / summary.savingsTargetCents : 0}
      />
    </div>
  );
}
