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
import StatusBadge from "@/components/console/status-badge";
import type { StatusVariant } from "@/components/console/status-variant";
import BlockPreview from "@/components/slack/BlockPreview";
import TextPreview from "@/components/slack/TextPreview";
import CampaignEditCard from "./CampaignEditCard";
import RecentDeliveriesCard, { type RecentDelivery } from "./RecentDeliveriesCard";
import {
  SEGMENT_LABELS,
  renderCampaignBlocks,
  renderCampaignMessage,
} from "@/lib/slack-campaigns";
import { hasUnsubscribeLink, type BuilderBlock } from "@/lib/slack-blocks";
import {
  cancelCampaignAction,
  deleteCampaignAction,
  resumeCampaignAction,
  runCampaignBatchAction,
  sendCampaignAction,
} from "@/app/actions/slack-campaigns";
import LocalDate, { numericDateTime } from "@/components/console/local-date";

const statusVariant: Record<string, StatusVariant> = {
  DRAFT: "awaiting",
  ACTIVE: "active",
  CANCELLED: "cancelled",
  COMPLETED: "delivered",
};

const previewContext = {
  name: "Sam",
  projectTitle: "your project",
  projectCount: 1,
  daysSinceSignup: 3,
};

type DeliveryCounts = {
  queued: number;
  sent: number;
  failed: number;
  unreachable: number;
  skipped: number;
};

export default function CampaignDetailClient({
  enabled,
  campaign,
  segmentOptions,
  deliveryCounts,
  recent,
}: {
  enabled: boolean;
  campaign: {
    id: string;
    name: string;
    message: string;
    blocks: BuilderBlock[];
    segment: string;
    segments: string[];
    status: string;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    cancelRequestedAt: string | null;
    createdByName: string;
  };
  segmentOptions: Array<{ segment: string; count: number }>;
  deliveryCounts: DeliveryCounts;
  recent: RecentDelivery[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isDraft = campaign.status === "DRAFT";
  const isActive = campaign.status === "ACTIVE";
  const isCancelled = campaign.status === "CANCELLED";

  const preview = useMemo(
    () => renderCampaignMessage(campaign.message, previewContext),
    [campaign.message],
  );
  const previewBlocks = useMemo(
    () => renderCampaignBlocks(campaign.blocks, previewContext),
    [campaign.blocks],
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
              variant={statusVariant[campaign.status] ?? "default"}
              label={campaign.status.toLowerCase()}
            />
            <p className="text-sm text-muted-foreground">
              created <LocalDate value={campaign.createdAt} />{" "}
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
        <CampaignEditCard
          campaign={{
            id: campaign.id,
            name: campaign.name,
            message: campaign.message,
            segments: campaign.segments,
            blocks: campaign.blocks,
          }}
          options={segmentOptions}
          onSaved={() => setEditing(false)}
        />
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
              {campaign.blocks.length > 0 ? (
                <BlockPreview blocks={previewBlocks} />
              ) : (
                <>
                  <pre className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 font-mono text-xs">
                    {campaign.message}
                  </pre>
                  <div className="rounded-lg border bg-muted/30 p-4">
                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Preview
                    </p>
                    <TextPreview
                      text={preview}
                      className="text-sm leading-relaxed"
                    />
                  </div>
                </>
              )}
              {!hasUnsubscribeLink(JSON.stringify(campaign.blocks)) && (
                <p className="text-xs text-muted-foreground">
                  A “Stop update DMs” button is appended automatically.
                </p>
              )}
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
                  Finished <LocalDate value={campaign.finishedAt} options={numericDateTime} />
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <RecentDeliveriesCard recent={recent} />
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