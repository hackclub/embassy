import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCents } from "@/lib/budget";
import type { StampOverview } from "@/lib/services/budgetStamps.service";

const numberFormat = new Intl.NumberFormat("en-US");

export default function ShopCard({ shop, className }: { shop: StampOverview["shop"]; className?: string }) {
  const statuses = [
    { label: "waiting", ...shop.pending, tone: "text-amber-500" },
    { label: "fulfilled", ...shop.fulfilled, tone: "text-sky-500" },
    { label: "cancelled", ...shop.cancelled, tone: "text-muted-foreground" },
  ];
  const topSpend = Math.max(1, ...shop.topItems.map((item) => item.stampsSpent));

  return (
    <Card className={`min-w-0 ${className ?? ""}`}>
      <CardHeader>
        <CardTitle className="font-departure text-base text-amber-500">shop</CardTitle>
        <CardDescription>
          Where the stamps go. {shop.activeItems} item{shop.activeItems === 1 ? "" : "s"} on sale. Orders by staff and removed test orders are left out.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid grid-cols-3 gap-2">
          {statuses.map((status) => (
            <div key={status.label} className="min-w-0 rounded-lg bg-muted/60 p-3">
              <p className="truncate font-departure text-[10px] uppercase tracking-widest text-muted-foreground">{status.label}</p>
              <p className={`mt-1 font-departure text-xl tabular-nums ${status.tone}`}>{numberFormat.format(status.orders)}</p>
              <p className="truncate text-xs text-muted-foreground">{numberFormat.format(status.stamps)} stamps</p>
            </div>
          ))}
        </div>

        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Most stamps spent on</p>
          {shop.topItems.length === 0 && <p className="text-sm text-muted-foreground">No orders yet.</p>}
          {shop.topItems.map((item) => (
            <div key={item.id} className="min-w-0 space-y-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate" title={item.name}>
                  {item.name}
                  <span className="text-muted-foreground"> ×{numberFormat.format(item.units)}</span>
                </span>
                <span className="shrink-0 font-departure tabular-nums">
                  {numberFormat.format(item.stampsSpent)}
                  <span className="ml-2 text-xs text-muted-foreground">{formatCents(item.valueCents)}</span>
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.max(2, (item.stampsSpent / topSpend) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>

        {shop.stockAlerts.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Running low</p>
            <div className="flex flex-wrap gap-1.5">
              {shop.stockAlerts.map((item) => (
                <Badge key={item.id} variant={item.level === "out" ? "destructive" : "outline"} className="max-w-full">
                  <span className="truncate">{item.name}</span>
                  <span className="font-departure">{item.level === "out" ? "sold out" : `${item.stock} left`}</span>
                </Badge>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
