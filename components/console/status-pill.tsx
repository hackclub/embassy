import { cn } from "@/lib/utils";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

const toneClasses: Record<StatusTone, string> = {
  neutral:
    "bg-status-neutral-bg text-status-neutral-fg border-status-neutral-border",
  info: "bg-status-info-bg text-status-info-fg border-status-info-border",
  success:
    "bg-status-success-bg text-status-success-fg border-status-success-border",
  warning:
    "bg-status-warning-bg text-status-warning-fg border-status-warning-border",
  danger: "bg-status-danger-bg text-status-danger-fg border-status-danger-border",
};

const dotClasses: Record<StatusTone, string> = {
  neutral: "bg-status-neutral-dot",
  info: "bg-status-info-dot",
  success: "bg-status-success-dot",
  warning: "bg-status-warning-dot",
  danger: "bg-status-danger-dot",
};

export function StatusPill({
  tone,
  children,
  className,
}: {
  tone: StatusTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-4xl border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        toneClasses[tone],
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("size-1.5 shrink-0 rounded-full", dotClasses[tone])}
      />
      {children}
    </span>
  );
}

export function MetaTag({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border border-status-neutral-border bg-status-neutral-bg px-1.5 py-px text-xs whitespace-nowrap text-status-neutral-fg",
        className,
      )}
    >
      {children}
    </span>
  );
}

export type AgeTone = "neutral" | "warning" | "danger";

export function ageTone(days: number): AgeTone {
  if (days >= 14) return "danger";
  if (days >= 7) return "warning";
  return "neutral";
}
