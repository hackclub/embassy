import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export type StageRowTone = "default" | "active" | "warning" | "error" | "muted";

export type StageRow = {
  label: string;
  count: number;
  hint?: string;
  tone?: StageRowTone;
};

const toneClasses: Record<StageRowTone, string> = {
  default: "bg-sky-500",
  active: "bg-emerald-500",
  warning: "bg-amber-500",
  error: "bg-red-500",
  muted: "bg-zinc-300",
};

export default function StageChartCard({
  title = "Orders by stage",
  description,
  rows,
  action,
}: {
  title?: string;
  description?: string;
  rows: StageRow[];
  action?: React.ReactNode;
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  const total = rows.reduce((sum, r) => sum + r.count, 0);

  return (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>
          {description ?? `${total} order${total === 1 ? "" : "s"} in the pipeline`}
        </CardDescription>
        {action}
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Nothing in the pipeline yet.
          </p>
        )}
        {rows.map((row) => (
          <div key={row.label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full ${
                    toneClasses[row.tone ?? "default"]
                  }`}
                />
                <span className="truncate">{row.label}</span>
              </span>
              <span className="shrink-0 tabular-nums font-medium">
                {row.count}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full ${
                  toneClasses[row.tone ?? "default"]
                } opacity-80`}
                style={{
                  width: `${Math.max(3, Math.round((row.count / max) * 100))}%`,
                }}
              />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
