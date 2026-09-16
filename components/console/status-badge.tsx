import { Badge } from "@/components/ui/badge";
import type { StatusVariant } from "./status-variant";

const variantClasses: Record<StatusVariant, string> = {
  awaiting: "border-amber-200 bg-amber-100 text-amber-900",
  "in-progress": "border-sky-200 bg-sky-100 text-sky-900",
  ready: "border-sky-200 bg-sky-100 text-sky-900",
  transit: "border-zinc-200 bg-zinc-100 text-zinc-700",
  delivered: "border-emerald-200 bg-emerald-100 text-emerald-900",
  cancelled: "border-red-200 bg-red-100 text-red-800",
  error: "border-red-200 bg-red-100 text-red-800",
  pending: "border-amber-200 bg-amber-100 text-amber-900",
  active: "border-emerald-200 bg-emerald-100 text-emerald-900",
  inactive: "border-red-200 bg-red-100 text-red-800",
  default: "border-zinc-200 bg-zinc-50 text-zinc-600",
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
