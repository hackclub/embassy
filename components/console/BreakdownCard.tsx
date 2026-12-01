import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export type BreakdownItem = { key: string; label: string; count: number };

export default function BreakdownCard({
  title,
  description,
  items,
  emptyLabel = "Nothing to show yet.",
}: {
  title: string;
  description?: string;
  items: BreakdownItem[];
  emptyLabel?: string;
}) {
  const max = Math.max(1, ...items.map((item) => item.count));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          <ul className="space-y-3" role="list">
            {items.map((item) => (
              <li key={item.key} className="space-y-1">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate">{item.label}</span>
                  <span className="tabular-nums text-muted-foreground">{item.count}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary/70"
                    style={{ width: `${(item.count / max) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
