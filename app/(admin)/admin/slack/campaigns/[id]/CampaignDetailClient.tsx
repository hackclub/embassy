"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BanIcon,
  PencilIcon,
  RotateCcwIcon,
  SendIcon,
  Trash2Icon,
  ZapIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import {
  CAMPAIGN_MESSAGE_MAX_LENGTH,
  CAMPAIGN_VARIABLES,
  SEGMENTS,
  renderCampaignMessage,
} from "@/lib/slack-campaigns";
import {
  cancelCampaignAction,
  deleteCampaignAction,
  resumeCampaignAction,
  runCampaignBatchAction,
  sendCampaignAction,
  updateCampaignAction,
} from "@/app/actions/slack-campaigns";

const STATUS_VARIANT: Record<string, StatusVariant> = {
  DRAFT: "awaiting",
  ACTIVE: "active",
  CANCELLED: "cancelled",
  COMPLETED: "delivered",
};

const SEGMENT_LABELS: Record<string, string> = {
  NEVER_STARTED: "Never started",
  PROJECT_NO_JOURNAL: "Project, no journals",
  JOURNALING_NO_SHIP: "Journaling, not shipped",
  SHIPPED: "Shipped",
  REJECTED: "Rejected",
  LAPSED: "Lapsed",
};

type DeliveryCounts = {
  queued: number;
  sent: number;
  failed: number;
  unreachable: number;
  skipped: number;
};

type RecentDelivery = {
  id: string;
  status: string;
  errorCode: string | null;
  skipReason: string | null;
  createdAt: string;
  sentAt: string | null;
  name: string;
};

export default function CampaignDetailClient({
  enabled,
  campaign,
  deliveryCounts,
  recent,
}: {
  enabled: boolean;
  campaign: {
    id: string;
    name: string;
    message: string;
    segment: string;
    segments: string[];
    status: string;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    cancelRequestedAt: string | null;
    createdByName: string;
  };
  deliveryCounts: DeliveryCounts;
  recent: RecentDelivery[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(campaign.name);
  const [message, setMessage] = useState(campaign.message);
  const [segments, setSegments] = useState<string[]>(campaign.segments);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isDraft = campaign.status === "DRAFT";
  const isActive = campaign.status === "ACTIVE";
  const isCancelled = campaign.status === "CANCELLED";

  const preview = useMemo(
    () =>
      renderCampaignMessage(campaign.message, {
        name: "Sam",
        projectTitle: "your project",
        projectCount: 1,
        journalCount: 0,
        daysSinceSignup: 3,
      }),
    [campaign.message],
  );

  async function run(action: () => Promise<unknown>, okText: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      if (result && typeof result === "object" && "error" in result) {
        setError(String(result.error));
      } else {
        setNotice(okText);
      }
      router.refresh();
    } catch {
      setError("The request failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (busy) return;
    if (!name.trim()) {
      setError("Campaign needs a name.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await updateCampaignAction(campaign.id, {
        name,
        message,
        segments,
      });
      if (result.error) setError(result.error);
      else {
        setEditing(false);
        setNotice("Draft saved.");
      }
      router.refresh();
    } catch {
      setError("Saving failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!enabled) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Slack outreach is off</CardTitle>
          <CardDescription>
            Set FEATURE_SLACK_OUTREACH=true to manage this campaign.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
          <div className="flex items-center gap-3">
            <StatusBadge
              variant={STATUS_VARIANT[campaign.status] ?? "default"}
              label={campaign.status.toLowerCase()}
            />
            <p className="text-sm text-muted-foreground">
              created {new Date(campaign.createdAt).toLocaleDateString("en-GB")}{" "}
              by {campaign.createdByName} · audience{" "}
              {campaign.segments
                ? campaign.segments
                    .map((value) => SEGMENT_LABELS[value] ?? value)
                    .join(" + ")
                : SEGMENT_LABELS[campaign.segment] ?? campaign.segment}
              {campaign.startedAt ? " · started sending" : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isDraft && (
              <>
                <Button
                  variant="outline"
                  onClick={() => setEditing((value) => !value)}
                  disabled={busy}
                >
                  <PencilIcon className="size-4" />
                  Edit
                </Button>
                <Button
                  onClick={() =>
                    run(
                      () => sendCampaignAction(campaign.id),
                      "Queued and draining now — the cron continues on its own.",
                    )
                  }
                  disabled={busy}
                >
                  <SendIcon className="size-4" />
                  {busy ? "Sending…" : "Send now"}
                </Button>
              </>
            )}
            {isActive && (
              <>
                <Button
                  variant="outline"
                  onClick={() =>
                    run(
                      () => runCampaignBatchAction(),
                      "Drained a batch. The cron keeps going.",
                    )
                  }
                  disabled={busy}
                >
                  <ZapIcon className="size-4" />
                  Drain batch
                </Button>
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() =>
                    run(
                      () => cancelCampaignAction(campaign.id),
                      "Stopped. Nothing else will be sent.",
                    )
                  }
                  disabled={busy}
                >
                  <BanIcon className="size-4" />
                  Stop
                </Button>
              </>
            )}
            {isCancelled && (
              <Button
                variant="outline"
                onClick={() =>
                  run(
                    () => resumeCampaignAction(campaign.id),
                    "Resumed. Queued rows will drain.",
                  )
                }
                disabled={busy}
              >
                <RotateCcwIcon className="size-4" />
                Resume
              </Button>
            )}
            {isDraft && (
              <Button
                variant="ghost"
                className="text-muted-foreground hover:text-destructive"
                onClick={() =>
                  run(
                    () => deleteCampaignAction(campaign.id),
                    "Campaign deleted.",
                  )
                }
                disabled={busy}
              >
                <Trash2Icon className="size-4" />
                Delete
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <p role="status" aria-live="polite" className="min-h-5 text-sm">
        {notice}
      </p>

      {isDraft && editing ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit draft</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Name</Label>
              <Input
                id="edit-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={120}
              />
            </div>
            <div className="space-y-2">
              <span className="text-sm font-medium">Audience</span>
              <div className="flex flex-wrap gap-2">
                {SEGMENTS.map((value) => {
                  const checked = segments.includes(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() =>
                        setSegments(
                          checked
                            ? segments.filter((v) => v !== value)
                            : [...segments, value],
                        )
                      }
                      aria-pressed={checked}
                      className={`rounded-md border px-2.5 py-1 text-sm transition-colors ${
                        checked
                          ? "border-primary bg-primary/10 text-primary-foreground"
                          : "hover:bg-muted"
                      }`}
                    >
                      {SEGMENT_LABELS[value]}
                    </button>
                  );
                })}
              </div>
              {segments.length === 0 && (
                <p className="text-xs text-destructive">
                  Pick at least one segment.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-message">Message</Label>
              <Textarea
                id="edit-message"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                rows={8}
              />
              <div className="flex flex-wrap gap-1.5">
                {CAMPAIGN_VARIABLES.map((variable) => (
                  <button
                    key={variable.token}
                    type="button"
                    className="rounded-md border px-2 py-1 text-xs font-mono text-muted-foreground hover:bg-muted"
                    onClick={() => setMessage((current) => `${current} ${variable.token}`)}
                  >
                    {variable.token}
                  </button>
                ))}
                <span
                  className={`ml-auto text-xs ${
                    message.length > CAMPAIGN_MESSAGE_MAX_LENGTH
                      ? "text-destructive"
                      : "text-muted-foreground"
                  }`}
                >
                  {message.length}/{CAMPAIGN_MESSAGE_MAX_LENGTH}
                </span>
              </div>
            </div>
            <Button onClick={saveEdit} disabled={busy}>
              {busy ? "Saving…" : "Save draft"}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Message</CardTitle>
              <CardDescription>
                Template as written, and how it lands for one member.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <pre className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 font-mono text-xs">
                {campaign.message}
              </pre>
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Preview
                </p>
                <p className="whitespace-pre-line text-sm leading-relaxed">
                  {preview}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Deliveries</CardTitle>
              <CardDescription>
                Live as the server drains the queue.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Stat label="Queued" value={deliveryCounts.queued} />
                <Stat label="Sent" value={deliveryCounts.sent} />
                <Stat label="Failed" value={deliveryCounts.failed} />
                <Stat label="Unreachable" value={deliveryCounts.unreachable} />
                <Stat label="Skipped" value={deliveryCounts.skipped} />
                <Stat
                  label="Total"
                  value={
                    deliveryCounts.queued +
                    deliveryCounts.sent +
                    deliveryCounts.failed +
                    deliveryCounts.unreachable +
                    deliveryCounts.skipped
                  }
                />
              </div>
              {campaign.finishedAt && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Finished {new Date(campaign.finishedAt).toLocaleString("en-GB")}
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Recent deliveries</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Detail</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Nobody queued yet.
                  </TableCell>
                </TableRow>
              ) : (
                recent.map((delivery) => (
                  <TableRow key={delivery.id}>
                    <TableCell>{delivery.name}</TableCell>
                    <TableCell>
                      <span className="font-mono text-xs">{delivery.status}</span>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {delivery.skipReason || delivery.errorCode || "—"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(delivery.createdAt).toLocaleString("en-GB")}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-hc text-2xl">{value}</p>
    </div>
  );
}