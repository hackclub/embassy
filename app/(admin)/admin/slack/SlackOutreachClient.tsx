"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/console/page-header";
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
  cancelSlackOutreachAction,
  queueSlackOutreachAction,
  requeueSlackOutreachAction,
  resendToMeAction,
  runSlackOutreachBatchAction,
} from "@/app/actions/slack-outreach";

type Counts = {
  eligible: number;
  retryable: number;
  allowed: number;
  denied: number;
  queued: number;
  sent: number;
  failed: number;
  unreachable: number;
  skipped: number;
};

type Props = {
  enabled: boolean;
  allowlistState: "restricted" | "noneAllowed" | "open";
  allowlistCount: number;
  counts: Counts;
  previewText: string;
  latestRun: { status: string; createdAtLabel: string } | null;
};

type Mode = "idle" | "queue" | "requeue" | "resend" | "send";

export default function SlackOutreachClient({
  enabled,
  allowlistState,
  allowlistCount,
  counts,
  previewText,
  latestRun,
}: Props) {
  const router = useRouter();
  const stopped = useRef(false);
  const [mode, setMode] = useState<Mode>("idle");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const busy = mode !== "idle";
  const nextBatch = Math.min(15, counts.queued);
  const allowlistCopy =
    allowlistState === "restricted"
      ? {
          title: "Allowlist restricts sends",
          description: `Only ${allowlistCount} allowlisted Slack account${
            allowlistCount === 1 ? "" : "s"
          } receive DMs. Everyone else is skipped.`,
        }
      : allowlistState === "noneAllowed"
        ? {
            title: "No one can receive DMs",
            description:
              "SLACK_OUTREACH_ALLOWED_SLACK_IDS is empty, and this environment only messages allowlisted IDs. Every row will be skipped.",
          }
        : {
            title: "Allowlist off",
            description: "Every eligible user can receive a DM.",
          };

  useEffect(() => {
    return () => {
      stopped.current = true;
    };
  }, []);

  async function queue() {
    setMode("queue");
    setError(null);
    setMessage(null);
    try {
      const result = await queueSlackOutreachAction();
      if (result.error) {
        setError(result.error);
      } else {
        setMessage(
          `Queued ${result.queued ?? 0}. ${result.skipped ?? 0} were already queued or ineligible.`,
        );
      }
      router.refresh();
    } catch {
      setError("The queue request failed. Try again.");
    } finally {
      setMode("idle");
    }
  }

  async function sendBatches() {
    if (busy) return;
    setMode("send");
    setError(null);
    setMessage(null);
    stopped.current = false;
    let first = true;
    let previousRemaining: number | null = null;
    try {
      for (;;) {
        if (stopped.current) break;
        const result = await runSlackOutreachBatchAction(
          first ? { resume: true } : undefined,
        );
        first = false;
        if (stopped.current) break;
        if (result.error) {
          setError(result.error);
          break;
        }
        if (result.stopped) {
          setMessage("Stopped. Resume any time.");
          break;
        }
        const sent = result.sent ?? 0;
        const remaining = result.remaining ?? 0;
        if (sent === 0 && previousRemaining === remaining) {
          setError(
            `No progress: 0 sent while ${remaining} remain. Check the deployment logs.`,
          );
          break;
        }
        previousRemaining = remaining;
        const claimed = result.claimed ?? 0;
        setMessage(
          claimed === 0 && remaining > 0
            ? `Claimed nothing; ${remaining} still queued. If attempts are exhausted, use Retry.`
            : `Sent ${sent} in this batch. ${remaining} left.`,
        );
        router.refresh();
        if (remaining === 0) break;
      }
    } catch {
      setError("The batch request failed. Try again.");
    } finally {
      setMode("idle");
    }
  }

  async function resendToMe() {
    setMode("resend");
    setError(null);
    setMessage(null);
    try {
      const result = await resendToMeAction();
      if (result.error) {
        setError(result.error);
      } else {
        setMessage(
          result.sent
            ? "Sent one DM to your Slack account."
            : "Nothing was sent; check the counts.",
        );
      }
      router.refresh();
    } catch {
      setError("The resend request failed. Try again.");
    } finally {
      setMode("idle");
    }
  }

  async function requeue() {
    setMode("requeue");
    setError(null);
    setMessage(null);
    try {
      const result = await requeueSlackOutreachAction();
      if (result.error) {
        setError(result.error);
      } else {
        setMessage(`Requeued ${result.requeued ?? 0}.`);
      }
      router.refresh();
    } catch {
      setError("The retry request failed. Try again.");
    } finally {
      setMode("idle");
    }
  }

  async function stop() {
    stopped.current = true;
    setError(null);
    try {
      const result = await cancelSlackOutreachAction();
      if ("error" in result) {
        setError(result.error);
      } else {
        setMessage("Stopped. Resume any time.");
      }
      router.refresh();
    } catch {
      setError("The stop request failed. Try again.");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Slack DMs"
        description="One consent DM per person. Opting out stops update DMs. Review results still arrive."
      />

      {!enabled ? (
        <Card>
          <CardHeader>
            <CardTitle>Off</CardTitle>
            <CardDescription>
              Set FEATURE_SLACK_OUTREACH=true, SLACK_BOT_TOKEN,
              SLACK_SIGNING_SECRET and SLACK_UPDATES_CHANNEL_ID to enable.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{allowlistCopy.title}</CardTitle>
              <CardDescription>{allowlistCopy.description}</CardDescription>
            </CardHeader>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Audience</CardTitle>
                <CardDescription>
                  {counts.eligible} people can be queued.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label="Updates allowed" value={counts.allowed} />
                <Row label="Opted out" value={counts.denied} />
                <Separator />
                <Row label="Queued" value={counts.queued} />
                <Row label="Sent" value={counts.sent} />
                <Row label="Failed" value={counts.failed} />
                <Row label="Unreachable" value={counts.unreachable} />
                <Row label="Skipped" value={counts.skipped} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Send</CardTitle>
                <CardDescription>
                  Batches of 15, about one per second. Closing this tab pauses
                  the run.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm">
                  {counts.sent} sent, {counts.queued} waiting.
                </p>
                {latestRun && (
                  <p className="text-muted-foreground text-xs">
                    Last run: {latestRun.status.toLowerCase()} ·{" "}
                    {latestRun.createdAtLabel}
                  </p>
                )}
                {error && (
                  <p role="alert" className="text-destructive text-sm">
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={queue} disabled={busy}>
                    {mode === "queue" ? "Queueing…" : "Queue DMs"}
                  </Button>
                  {counts.retryable > 0 && (
                    <Button onClick={requeue} disabled={busy} variant="outline">
                      {mode === "requeue"
                        ? "Retrying…"
                        : `Retry failed or stalled (${counts.retryable})`}
                    </Button>
                  )}
                  <Button
                    onClick={resendToMe}
                    disabled={busy}
                    variant="outline"
                  >
                    {mode === "resend" ? "Sending…" : "Resend to me"}
                  </Button>
                  <Button
                    onClick={sendBatches}
                    disabled={busy}
                    variant="secondary"
                  >
                    {mode === "send"
                      ? "Sending…"
                      : `Send next batch (${nextBatch})`}
                  </Button>
                  <Button
                    onClick={stop}
                    disabled={mode !== "send"}
                    variant="outline"
                  >
                    Stop
                  </Button>
                </div>
                <p role="status" aria-live="polite" className="min-h-5 text-sm">
                  {message}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="whitespace-pre-line">{previewText}</p>
              <div className="flex gap-2">
                <Button disabled>Join the channel</Button>
                <Button disabled variant="destructive">
                  Stop update DMs
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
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
