import Link from "next/link";
import { cn } from "cn";

export type MetricTone = "default" | "success" | "warning" | "danger";

const toneClasses: Record<MetricTone, { tile: string; icon: string }> = {
  default: { tile: "bg-card", icon: "text-muted-foreground/70" },
  success: { tile: "bg-card", icon: "text-status-success-dot" },
  warning: {
    tile: "border-status-warning-border bg-status-warning-bg",
    icon: "text-status-warning-dot",
  },
  danger: {
    tile: "border-status-danger-border bg-status-danger-bg",
    icon: "text-status-danger-dot",
  },
};

export default function MetricTile({
  label,
  value,
  hint,
  href,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  href?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: MetricTone;
}) {
  const classes = toneClasses[tone];
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className="truncate">{label}</span>
        {Icon ? <Icon className={cn("size-4 shrink-0", classes.icon)} /> : null}
      </span>
      <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
      {hint ? <span className="truncate text-xs text-muted-foreground">{hint}</span> : null}
    </>
  );
  const className = cn(
    "flex min-w-0 flex-col gap-2 rounded-xl border p-4 shadow-console",
    classes.tile,
  );

  if (!href) return <div className={className}>{body}</div>;
  return (
    <Link
      href={href}
      className={cn(
        className,
        "transition-colors hover:border-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
      )}
    >
      {body}
    </Link>
  );
}
