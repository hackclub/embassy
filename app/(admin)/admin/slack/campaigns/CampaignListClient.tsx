"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2Icon, ZapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import StatusBadge from "@/components/console/status-badge";
import type { StatusVariant } from "@/components/console/status-variant";
import { deleteCampaignAction, runCampaignBatchAction } from "@/app/actions/slack-campaigns";
import type { CampaignRow } from "./page";
import LocalDate from "@/components/console/local-date";

const STATUS_VARIANT: Record<string, StatusVariant> = {
  DRAFT: "awaiting",
  ACTIVE: "active",
  CANCELLED: "cancelled",
  COMPLETED: "delivered",
};

export default function CampaignListClient({
  initialRows,
}: {
  initialRows: CampaignRow[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function drainNow() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await runCampaignBatchAction();
      if (result.error) setError(result.error);
      else
        setMessage(
          `Drained a batch: ${result.drained ?? 0} sent. Queued rows keep going on the cron.`,
        );
      router.refresh();
    } catch {
      setError("The drain request failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, name: string) {
    if (!window.confirm(`Delete draft campaign "${name}"?`)) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await deleteCampaignAction(id);
      if ("error" in result) setError(result.error);
      else setMessage(`Deleted "${name}".`);
      router.refresh();
    } catch {
      setError("The delete request failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {initialRows.length} campaign{initialRows.length === 1 ? "" : "s"}.
          The cron drains every 15 minutes; use Drain now for an immediate
          batch.
        </p>
        <Button onClick={drainNow} disabled={busy} variant="outline">
          <ZapIcon className="size-4" />
          Drain now
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <p role="status" aria-live="polite" className="min-h-5 text-sm">
        {message}
      </p>

      {initialRows.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No campaigns yet</CardTitle>
            <CardDescription>
              Pick an audience, write one message, and let the server deliver
              it. Opted-out users are always excluded.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/admin/slack/campaigns/new" />}>
              Write the first campaign
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Audience</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Queued</TableHead>
                  <TableHead className="text-right">Sent</TableHead>
                  <TableHead className="text-right">Failed</TableHead>
                  <TableHead className="text-right">Skipped</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {initialRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link
                        href={`/admin/slack/campaigns/${row.id}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {row.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        <LocalDate value={row.createdAt} />
                      </p>
                    </TableCell>
                    <TableCell>{row.audience}</TableCell>
                    <TableCell>
                      <StatusBadge
                        variant={STATUS_VARIANT[row.status] ?? "default"}
                        label={row.status.toLowerCase()}
                      />
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {row.deliverQueued}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {row.deliverSent}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {row.deliverFailed}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {row.deliverSkipped}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.status === "DRAFT" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => remove(row.id, row.name)}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2Icon className="size-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}