"use client";

import { useTransition } from "react";
import { ArrowUpRightIcon, BellRingIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/console/toaster";
import { formatCents } from "@/lib/budget";
import { sendBudgetReminderAction, syncBudgetAction } from "@/app/actions/budget";
import AddEntryDialog from "./addEntryDialog";

function ago(iso: string | null): string {
  if (!iso) return "never";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

export default function BudgetToolbar({
  hcbUrl,
  hcbSyncedAt,
  hcbError,
  airtableSyncedAt,
  airtableError,
  slackReady,
  attention,
}: {
  hcbUrl: string | null;
  hcbSyncedAt: string | null;
  hcbError: string | null;
  airtableSyncedAt: string | null;
  airtableError: string | null;
  slackReady: boolean;
  attention: { missingReceipts: number; uncategorized: number; overpaidOrders: number; overpaidCents: number };
}) {
  const { toast } = useToast();
  const [syncing, startSync] = useTransition();
  const [reminding, startRemind] = useTransition();

  const runSync = () =>
    startSync(async () => {
      const result = await syncBudgetAction();
      toast(
        result.error
          ? { title: "Sync had problems", description: result.error, tone: "danger" }
          : { title: "Synced", description: result.ok },
      );
    });

  const runRemind = () =>
    startRemind(async () => {
      const result = await sendBudgetReminderAction();
      toast(
        result.error
          ? { title: "Not sent", description: result.error, tone: "danger" }
          : { title: result.ok ?? "Sent" },
      );
    });

  const problems = [
    hcbError && `HCB sync failed: ${hcbError}`,
    airtableError && `Airtable sync failed: ${airtableError}`,
    attention.overpaidOrders > 0 &&
      `${attention.overpaidOrders} shop order${attention.overpaidOrders === 1 ? " was" : "s were"} paid far above the item price (${formatCents(attention.overpaidCents)} counted as payouts). If ${attention.overpaidOrders === 1 ? "it was a test, remove it" : "they were tests, remove them"} under fulfillment below.`,
    attention.missingReceipts > 0 &&
      `${attention.missingReceipts} HCB spend${attention.missingReceipts === 1 ? " is" : "s are"} missing a receipt.`,
    attention.uncategorized > 0 &&
      `${attention.uncategorized} entr${attention.uncategorized === 1 ? "y has" : "ies have"} no category yet.`,
  ].filter((problem): problem is string => Boolean(problem));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-semibold tracking-tight">Budget</h1>
        <div className="flex flex-wrap gap-2">
          {hcbUrl && (
            <Button variant="ghost" size="sm" render={<a href={hcbUrl} target="_blank" rel="noreferrer" />}>
              HCB
              <ArrowUpRightIcon />
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={runRemind}
            disabled={reminding || !slackReady}
            title={slackReady ? "Post today's check-in to Slack" : "Set SLACK_BOT_TOKEN and SLACK_BUDGET_CHANNEL_ID"}
          >
            <BellRingIcon />
            {reminding ? "Posting…" : "Post check-in"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={runSync}
            disabled={syncing}
            title={`HCB synced ${ago(hcbSyncedAt)} · Airtable synced ${ago(airtableSyncedAt)}`}
          >
            <RefreshCwIcon className={syncing ? "animate-spin" : undefined} />
            {syncing ? "Syncing…" : "Sync now"}
          </Button>
          <AddEntryDialog />
        </div>
      </div>

      {problems.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-amber-500" />
          <ul className="min-w-0 space-y-0.5 break-words">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
