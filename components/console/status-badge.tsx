import { Badge } from "@/components/ui/badge";
import type { StatusVariant } from "./status-variant";

const variantClasses: Record<StatusVariant, string> = {
  awaiting:
    "border-status-warning-border bg-status-warning-bg text-status-warning-fg",
  "in-progress":
    "border-status-info-border bg-status-info-bg text-status-info-fg",
  ready: "border-status-info-border bg-status-info-bg text-status-info-fg",
  transit:
    "border-status-neutral-border bg-status-neutral-bg text-status-neutral-fg",
  delivered:
    "border-status-success-border bg-status-success-bg text-status-success-fg",
  cancelled:
    "border-status-danger-border bg-status-danger-bg text-status-danger-fg",
  error: "border-status-danger-border bg-status-danger-bg text-status-danger-fg",
  pending:
    "border-status-warning-border bg-status-warning-bg text-status-warning-fg",
  active:
    "border-status-success-border bg-status-success-bg text-status-success-fg",
  inactive:
    "border-status-danger-border bg-status-danger-bg text-status-danger-fg",
  default: "border-govuk-grey-2 text-govuk-grey-4",
};

const variantLabels: Record<StatusVariant, string> = {
  awaiting: "Awaiting details",
  "in-progress": "In progress",
  ready: "Ready",
  transit: "In transit",
  delivered: "Delivered",
  cancelled: "Cancelled",
  error: "Error",
  pending: "Pending",
  active: "Active",
  inactive: "Inactive",
  default: "Unknown",
};

export default function StatusBadge({
  variant,
  label,
  className = "",
}: {
  variant: StatusVariant;
  label?: string;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={`font-medium normal-case tracking-normal ${variantClasses[variant]} ${className}`}
    >
      {label ?? variantLabels[variant]}
    </Badge>
  );
}

export type { StatusVariant };
