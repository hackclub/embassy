"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { HashIcon, UserPlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  addChannelInviteIgnoreAction,
  queueChannelInvitesAction,
  removeChannelInviteIgnoreAction,
  runChannelInviteBatchAction,
} from "@/app/actions/slack-channel-invites";
import type {
  ChannelInviteStats,
  InviteIgnore,
} from "@/lib/services/slack-channel-invite.service";

type Mode = "idle" | "queue" | "run";

export default function ChannelInvitesCard({
  enabled,
  channelId,
  stats,
  ignores,
}: {
  enabled: boolean;
  channelId: string;
  stats: ChannelInviteStats;
  ignores: InviteIgnore[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [ignoreId, setIgnoreId] = useState("");
  const [ignoreBusy, setIgnoreBusy] = useState(false);

  const busy = mode !== "idle" || ignoreBusy;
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

  async function addIgnore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = ignoreId.trim();
    if (!value) return;
    setIgnoreBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await addChannelInviteIgnoreAction(value);
      if (result.error) {
        setError(result.error);
      } else {
        setIgnoreId("");
        setMessage(`Never inviting ${value.toUpperCase()}.`);
        router.refresh();
      }
    } catch {
      setError("Could not save that Slack user id.");
    } finally {
      setIgnoreBusy(false);
    }
  }

  async function removeIgnore(slackId: string) {
    setIgnoreBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await removeChannelInviteIgnoreAction(slackId);
      if (result.error) {
        setError(result.error);
      } else {
        setMessage(`${slackId} can be invited again.`);
        router.refresh();
      }
    } catch {
      setError("Could not remove that Slack user id.");
    } finally {
      setIgnoreBusy(false);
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
        <Separator />
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <div className="space-y-2">
          <p className="font-medium">Never invite</p>
          <form onSubmit={addIgnore} className="flex gap-2">
            <Input
              value={ignoreId}
              onChange={(event) => setIgnoreId(event.target.value)}
              placeholder="U0123ABCD"
              className="font-mono"
              aria-label="Slack user id to ignore"
            />
            <Button
              type="submit"
              variant="outline"
              disabled={busy || ignoreId.trim().length === 0}
            >
              Ignore
            </Button>
          </form>
          {ignores.length === 0 ? (
            <p className="text-xs text-muted-foreground">No one ignored.</p>
          ) : (
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {ignores.map((ignore) => (
                <li
                  key={ignore.slackId}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="font-mono text-xs">{ignore.slackId}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => removeIgnore(ignore.slackId)}
                    disabled={busy}
                  >
                    <XIcon className="size-4" />
                    <span className="sr-only">
                      Stop ignoring {ignore.slackId}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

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
