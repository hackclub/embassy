import { CheckCircle2Icon, TriangleAlertIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { creditsToCents, formatCents, formatPercent } from "@/lib/budget";
import type { StampOverview } from "@/lib/services/budgetStamps.service";

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function BigStat({ label, value, hint, tone }: { label: string; value: number; hint: string; tone: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-departure text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className={`mt-1 truncate font-departure text-2xl tabular-nums ${tone}`}>{numberFormat.format(value)}</p>
      <p className="truncate text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-2 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="shrink-0 font-departure tabular-nums">{value}</span>
    </div>
  );
}

function Check({ passed, okText, badText }: { passed: boolean; okText: string; badText: string }) {
  return (
    <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${passed ? "bg-emerald-500/10" : "bg-amber-500/10"}`}>
      {passed ? (
        <CheckCircle2Icon className="mt-px size-3.5 shrink-0 text-emerald-500" />
      ) : (
        <TriangleAlertIcon className="mt-px size-3.5 shrink-0 text-amber-500" />
      )}
      <span>{passed ? okText : badText}</span>
    </div>
  );
}

export default function StampsCard({ overview, className }: { overview: StampOverview; className?: string }) {
  const { stamps, people } = overview;
  const scale = Math.max(1, stamps.issued, stamps.spentNet + stamps.inWallets);
  const empty = stamps.issued === 0 && stamps.inWallets === 0 && people.transactions === 0;
  const flow = [
    { label: "spent in the shop", value: Math.max(0, stamps.spentOnShop - stamps.refunded), fill: "bg-sky-500" },
    { label: "spent elsewhere", value: stamps.spentElsewhere, fill: "bg-violet-500" },
    { label: "unspent in wallets", value: stamps.inWallets, fill: "bg-amber-500" },
  ].filter((part) => part.value > 0);

  return (
    <Card className={`min-w-0 ${className ?? ""}`}>
      <CardHeader>
        <CardTitle className="font-departure text-base text-amber-500">stamps</CardTitle>
        <CardDescription>Participants only; staff accounts are left out. Each stamp is worth {formatCents(creditsToCents(1))}, ten per approved hour.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {empty ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            <p className="font-medium text-foreground">No stamps in this database yet.</p>
            <p className="mt-1">
              Stamps are recorded when a review is approved.
              {stamps.expectedFromHours > 0 &&
                ` The ${numberFormat.format(stamps.expectedFromHours / 10)}h shipped to Unified should have given out about ${numberFormat.format(stamps.expectedFromHours)}.`}
            </p>
          </div>
        ) : (
          <>
          <div className="grid grid-cols-3 gap-4">
            <BigStat label="given out" value={stamps.issued} hint={formatCents(stamps.issuedValueCents)} tone="text-emerald-500" />
            <BigStat label="spent" value={stamps.spentNet} hint={`${formatPercent(stamps.spentShare)} of issued`} tone="text-sky-500" />
            <BigStat
              label="unspent"
              value={stamps.inWallets}
              hint={`${formatCents(stamps.walletValueCents)}, in payouts owed`}
              tone="text-amber-500"
            />
          </div>

          <div>
            <div className="flex h-3 gap-0.5 overflow-hidden rounded-sm bg-muted">
              {flow.map((part) => (
                <div
                  key={part.label}
                  title={`${part.label}: ${numberFormat.format(part.value)}`}
                  className={`dither-fill h-full ${part.fill}`}
                  style={{ width: `${(part.value / scale) * 100}%` }}
                />
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {flow.map((part) => (
                <span key={part.label} className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className={`size-2 rounded-sm ${part.fill}`} />
                  {part.label} <span className="font-departure tabular-nums text-foreground">{numberFormat.format(part.value)}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="grid gap-x-8 text-sm sm:grid-cols-2">
            <div>
              <Stat label="Earned from reviews" value={numberFormat.format(stamps.earned)} />
              <Stat label="Admin adjustments and clawbacks" value={`${stamps.adjusted > 0 ? "+" : ""}${numberFormat.format(stamps.adjusted)}`} />
              <Stat label="Refunded from cancelled orders" value={numberFormat.format(stamps.refunded)} />
              <Stat label="Ledger transactions" value={numberFormat.format(people.transactions)} />
            </div>
            <div>
              <Stat label="Makers who earned stamps" value={numberFormat.format(people.earners)} />
              <Stat label="Makers with stamps left" value={numberFormat.format(people.holders)} />
              <Stat label="Average wallet" value={numberFormat.format(people.averageWallet)} />
              <Stat label="Biggest wallet" value={numberFormat.format(people.biggestWallet)} />
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {stamps.issued > 0 && (
              <Check
                passed={Math.abs(stamps.issuanceDrift) < 5}
                okText={`Stamps given out match ${numberFormat.format(stamps.expectedFromHours)} expected from shipped hours.`}
                badText={`${numberFormat.format(Math.abs(stamps.issuanceDrift))} ${stamps.issuanceDrift > 0 ? "more" : "fewer"} stamps given out than shipped hours × 10 (${numberFormat.format(stamps.expectedFromHours)}).`}
              />
            )}
            <Check
              passed={stamps.ledgerDrift === 0}
              okText="The stamp ledger agrees with every wallet balance."
              badText={`Wallet balances are off from the ledger by ${numberFormat.format(stamps.ledgerDrift)} stamps.`}
            />
          </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
