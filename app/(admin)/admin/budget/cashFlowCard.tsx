import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents } from "@/lib/budget";

type Week = { week: string; inCents: number; outCents: number };

function shortDate(isoDay: string): string {
  return new Date(`${isoDay}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export default function CashFlowCard({ flow, className }: { flow: Week[]; className?: string }) {
  const max = Math.max(1, ...flow.flatMap((week) => [week.inCents, week.outCents]));
  const totalIn = flow.reduce((sum, week) => sum + week.inCents, 0);
  const totalOut = flow.reduce((sum, week) => sum + week.outCents, 0);

  return (
    <Card className={`min-w-0 ${className ?? ""}`}>
      <CardHeader>
        <CardTitle className="font-departure text-base text-amber-500">cash flow per week</CardTitle>
        <CardDescription>Money in and out of the account each week, transfers between HCB budgets left out.</CardDescription>
        <div className="flex flex-wrap gap-4 pt-1 font-departure text-[11px] uppercase tracking-wider text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-sm bg-emerald-500" /> in · {formatCents(totalIn)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-sm bg-sky-500" /> out · {formatCents(totalOut)}
          </span>
        </div>
      </CardHeader>
      <CardContent>
        {flow.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">No transactions yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="flex h-48 min-w-full items-end gap-3 border-b border-border pb-px" style={{ minWidth: flow.length * 48 }}>
              {flow.map((week) => (
                <div key={week.week} className="group flex h-full flex-1 flex-col justify-end">
                  <div className="flex h-full items-end justify-center gap-1">
                    {[
                      { cents: week.inCents, fill: "bg-emerald-500", label: "in" },
                      { cents: week.outCents, fill: "bg-sky-500", label: "out" },
                    ].map((bar) => (
                      <div
                        key={bar.label}
                        title={`${bar.label} ${formatCents(bar.cents)} · week of ${shortDate(week.week)}`}
                        className={`dither-fill w-full max-w-5 rounded-t-sm ${bar.fill} opacity-85 transition-opacity group-hover:opacity-100`}
                        style={{ height: `${bar.cents > 0 ? Math.max(2, (bar.cents / max) * 100) : 0}%` }}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 flex min-w-full gap-3" style={{ minWidth: flow.length * 48 }}>
              {flow.map((week) => (
                <span key={week.week} className="flex-1 text-center font-departure text-[10px] text-muted-foreground">
                  {shortDate(week.week)}
                </span>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
