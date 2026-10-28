"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { HashIcon, UserPlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  queueChannelInvitesAction,
  runChannelInviteBatchAction,
} from "@/app/actions/slack-channel-invites";
import type { ChannelInviteStats } from "@/lib/services/slack-channel-invite.service";

type Mode = "idle" | "queue" | "run";

export default function ChannelInvitesCard({
  enabled,
  channelId,
  stats,
}: {
  enabled: boolean;
  channelId: string;
  stats: ChannelInviteStats;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const busy = mode !== "idle";
  const waiting = stats.queued + stats.sending;

  async function queue() {
    setMode("queue");
    setError(null);
    setMessage(null);
    try {
      const result = await queueChannelInvitesAction();
      if (result.error) {
        setError(result.error);
      } else {
        setMessage(
          `Queued ${result.queued ?? 0} of ${result.considered ?? 0} sign-ups. ` +
            `${result.alreadyMembers ?? 0} were already in the channel.`,
        );
      }
      router.refresh();
    } catch {
      setError("The queue request failed. Try again.");
    } finally {
      setMode("idle");
    }
  }

  async function runNow() {
    setMode("run");
    setError(null);
    setMessage(null);
    try {
      const result = await runChannelInviteBatchAction();
      if (result.error) {
        setError(result.error);
      } else {
        setMessage(
          `Added ${result.sent ?? 0} now, skipped ${result.skipped ?? 0}. ` +
            `${result.remaining ?? 0} still waiting for the server.`,
        );
      }
      router.refresh();
    } catch {
      setError("The invite request failed. Try again.");
    } finally {
      setMode("idle");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserPlusIcon className="size-4" />
          Channel invites
        </CardTitle>
        <CardDescription>
          Adds every sign-up to the community channel. New sign-ups queue
          automatically, and the server works through the queue on its 15-minute
          cron.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <HashIcon className="size-3.5" />
          <span className="font-mono">
            {channelId || "no channel configured"}
          </span>
        </div>

        {!enabled ? (
          <p className="text-muted-foreground">
            Off. Set SLACK_CHANNEL_INVITE_CHANNEL_ID to the channel id and
            enable Slack outreach.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              <Row
                label="Signed up with Slack"
                value={stats.signedUpWithSlack}
              />
              <Row label="Added" value={stats.sent} />
              <Row label="Waiting" value={waiting} />
              <Row label="Failed" value={stats.failed} />
              <Row label="Skipped" value={stats.skipped} />
            </div>
            {stats.skippedReasons.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Skipped:{" "}
                {stats.skippedReasons
                  .slice(0, 4)
                  .map((reason) => `${reason.code} (${reason.count})`)
                  .join(", ")}
              </p>
            )}
            <Separator />
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={queue} disabled={busy}>
                <UserPlusIcon className="size-4" />
                {mode === "queue" ? "Queueing…" : "Add everyone"}
              </Button>
              <Button
                onClick={runNow}
                disabled={busy || waiting === 0}
                variant="secondary"
              >
                {mode === "run"
                  ? "Adding…"
                  : `Add next batch now (${waiting})`}
              </Button>
            </div>
          </>
        )}

        <p role="status" aria-live="polite" className="min-h-5 text-sm">
          {message}
        </p>
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}
