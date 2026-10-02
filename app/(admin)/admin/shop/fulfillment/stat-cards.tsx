"use client";

import {
  AlertTriangleIcon,
  CoinsIcon,
  GiftIcon,
  TimerIcon,
  type LucideIcon,
} from "lucide-react";
import { ageTone } from "@/components/console/status-pill";
import { cn } from "@/lib/utils";
import { formatDate, waitingDays, type QueueSummary } from "./order-utils";

/** Only the three accents a stat card can escalate to. */
type Accent = "neutral" | "warning" | "danger";

const accentClasses: Record<Accent, string> = {
  neutral: "border-status-neutral-border",
  warning: "border-status-warning-border bg-status-warning-bg",
  danger: "border-status-danger-border bg-status-danger-bg",
};

const iconClasses: Record<Accent, string> = {
  neutral: "text-status-neutral-dot",
  warning: "text-status-warning-dot",
  danger: "text-status-danger-dot",
};

/**
 * The queue at a glance. Each card is a shortcut: the pending card jumps to the
 * pending tab, the age card opens the order that's been waiting longest.
 *
 * Cards only render as buttons when they actually go somewhere — an
 * unclickable "card" is just a box, and a box that looks clickable isn't.
 */
export default function StatCards({
  summary,
  oldestPending,
  onShowPending,
  onShowOldest,
}: {
  summary: QueueSummary;
  oldestPending: { id: string; buyer: string } | null;
  onShowPending: () => void;
  onShowOldest: () => void;
}) {
  const oldestDays = summary.oldestPendingAt
    ? waitingDays(summary.oldestPendingAt)
    : 0;
  const tone: Accent = oldestPending ? ageTone(oldestDays) : "neutral";

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        icon={GiftIcon}
        label="Awaiting fulfillment"
        value={summary.pending}
        hint={
          summary.pending === 0
            ? "Nothing to post"
            : `${summary.pending} order${summary.pending === 1 ? "" : "s"} to post`
        }
        onClick={onShowPending}
      />
      <StatCard
        icon={TimerIcon}
        label="Oldest waiting"
        value={
          summary.oldestPendingAt
            ? `${oldestDays} ${oldestDays === 1 ? "day" : "days"}`
            : "—"
        }
        hint={
          oldestPending
            ? oldestPending.buyer
            : summary.oldestPendingAt
              ? formatDate(summary.oldestPendingAt)
              : "Queue is clear"
        }
        accent={tone}
        onClick={oldestPending ? () => onShowOldest() : undefined}
      />
      <StatCard
        icon={GiftIcon}
        label="Prizes to post"
        value={summary.unitsToShip}
        hint={
          summary.pending === 0
            ? "Nothing outstanding"
            : summary.unitsToShip === 1
              ? "1 item"
              : `${summary.unitsToShip} items across the queue`
        }
      />
      <StatCard
        icon={CoinsIcon}
        label="Credits committed"
        value={summary.pendingCredits}
        hint={
          summary.pending === 0
            ? "Nothing owed"
            : `from ${summary.pending} buyer${summary.pending === 1 ? "" : "s"}`
        }
      />
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  accent = "neutral",
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  value: number | string;
  hint: string;
  accent?: Accent;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="flex items-center gap-1.5">
        {accent !== "neutral" && (
          <AlertTriangleIcon className={cn("size-3.5", iconClasses[accent])} />
        )}
        <Icon className={cn("size-3.5", iconClasses[accent])} />
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
      </div>
      <p
        className={cn(
          "mt-1 text-2xl leading-none font-semibold tracking-tight tabular-nums",
          value === 0 || value === "—" ? "text-muted-foreground" : "text-foreground",
        )}
      >
        {value}
      </p>
      <p className="mt-1 truncate text-xs text-muted-foreground">{hint}</p>
    </>
  );

  const shell =
    "rounded-lg border bg-card p-3 text-card-foreground text-left transition-colors";

  if (!onClick) {
    return <div className={cn(shell, accentClasses[accent])}>{body}</div>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${value}. ${hint}`}
      className={cn(
        shell,
        accentClasses[accent],
        "hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
      )}
    >
      {body}
    </button>
  );
}
