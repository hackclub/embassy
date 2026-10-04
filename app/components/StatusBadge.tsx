"use client";

import type { StatusVariant } from "./status-variant";

/* These variants used to be "govuk-tag govuk-tag--yellow" and friends, but
   globals.css only ever defined .govuk-tag and .govuk-tag--grey. The four
   colour modifiers did not exist, so every state fell through to the base
   .govuk-tag blue on the public tracking page: Delivered, Cancelled, Error,
   Pending and Awaiting were all the same tag, and the colour was carrying
   meaning it did not have. Repointed at the --color-status-* pairs, which
   globals.css documents as clearing AA on their own tinted backgrounds.

   The tag shape (uppercase, tight tracking, small) is kept in local classes
   rather than reusing .govuk-tag, because .govuk-tag hardcodes the blue
   background and that is exactly what we are removing. */
const SHAPE =
  "inline-block px-2.5 py-1 text-xs font-bold uppercase tracking-[0.03em] whitespace-nowrap";

const toneClasses = {
  warning: "border border-status-warning-border bg-status-warning-bg text-status-warning-fg",
  info: "border border-status-info-border bg-status-info-bg text-status-info-fg",
  neutral: "border border-status-neutral-border bg-status-neutral-bg text-status-neutral-fg",
  success: "border border-status-success-border bg-status-success-bg text-status-success-fg",
  danger: "border border-status-danger-border bg-status-danger-bg text-status-danger-fg",
} as const;

type Tone = keyof typeof toneClasses;

const variantTones: Record<StatusVariant, Tone> = {
  awaiting: "warning",
  "in-progress": "info",
  ready: "info",
  transit: "neutral",
  delivered: "success",
  cancelled: "danger",
  error: "danger",
  pending: "warning",
  active: "success",
  inactive: "danger",
  default: "neutral",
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

interface StatusBadgeProps {
  variant: StatusVariant;
  label?: string;
  className?: string;
}

export default function StatusBadge({
  variant,
  label,
  className = "",
}: StatusBadgeProps) {
  return (
    <span className={`${SHAPE} ${toneClasses[variantTones[variant]]} ${className}`}>
      {label ?? variantLabels[variant]}
    </span>
  );
}

export type { StatusVariant };
