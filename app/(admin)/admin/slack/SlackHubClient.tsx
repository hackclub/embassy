"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRightIcon,
  BanIcon,
  MegaphoneIcon,
  PlayIcon,
  RotateCcwIcon,
  SendIcon,
  SparklesIcon,
  UserCheckIcon,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelSlackOutreachAction,
  queueSlackOutreachAction,
  requeueSlackOutreachAction,
  resendToMeAction,
  runSlackOutreachBatchAction,
} from "@/app/actions/slack-outreach";
import { sendDirectDmAction } from "@/app/actions/slack-direct";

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

type SegmentView = {
  segment: string;
  label: string;
  description: string;
  count: number;
  sample: {
    id: string;
    name: string;
    projectTitle: string | null;
    journalCount: number;
    daysSinceSignup: number;
  } | null;
};

type DirectDmView = {
  id: string;
  slackId: string;
  message: string;
  status: string;
  attempts: number;
  errorCode: string | null;
  createdAtLabel: string;
};

type Props = {
  enabled: boolean;
  allowlistState: "restricted" | "noneAllowed" | "open";
  allowlistCount: number;
  counts: Counts;
  segments: SegmentView[];
  campaignsActive: number;
  directDms: DirectDmView[];
  previewText: string;
  latestRun: { status: string; createdAtLabel: string } | null;
};

type Mode = "idle" | "queue" | "requeue" | "resend" | "send";

export default function SlackHubClient({
  enabled,
  allowlistState,
  allowlistCount,
  counts,
  segments,
  campaignsActive,
  directDms,
  previewText,
  latestRun,
}: Props) {
  const router = useRouter();
  const stopped = useRef(false);
  const [mode, setMode] = useState<Mode>("idle");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [slackId, setSlackId] = useState("");
  const [dmMessage, setDmMessage] = useState("");
  const [dmBusy, setDmBusy] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);
  const [dmResult, setDmResult] = useState<string | null>(null);

  const busy = mode !== "idle";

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
      if (result.error) setError(result.error);
      else
        setMessage(
          `Queued ${result.queued ?? 0}. ${result.skipped ?? 0} were already queued or ineligible.`,
        );
      router.refresh();
    } catch {
      setError("The queue request failed. Try again.");
    } finally {
      setMode("idle");
    }
  }

  async function sendNow() {
    if (busy) return;
    setMode("send");
    setError(null);
    setMessage(null);
    stopped.current = false;
    try {
      const result = await runSlackOutreachBatchAction({ resume: true });
      if (stopped.current) return;
      if (result.error) setError(result.error);
      else if (result.stopped) setMessage("Stopped. Resume any time.");
      else if ((result.sent ?? 0) === 0 && (result.remaining ?? 0) > 0)
        setMessage(
          `Claimed nothing; ${result.remaining} still queued. If attempts are exhausted, use Retry.`,
        );
      else
        setMessage(
          `Sent ${result.sent ?? 0} now. ${result.remaining ?? 0} left — the server continues on its own.`,
        );
      router.refresh();
    } catch {
      setError("The send request failed. Try again.");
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
      if (result.error) setError(result.error);
      else
        setMessage(
          result.sent ? "Sent one DM to your Slack account." : "Nothing was sent; check the counts.",
        );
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
      if (result.error) setError(result.error);
      else setMessage(`Requeued ${result.requeued ?? 0}.`);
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
      if ("error" in result) setError(result.error);
      else setMessage("Stopped. Resume any time.");
      router.refresh();
    } catch {
      setError("The stop request failed. Try again.");
    }
  }

  async function sendDirect() {
    setDmBusy(true);
    setDmError(null);
    setDmResult(null);
    try {
      const result = await sendDirectDmAction({
        slackId,
        message: dmMessage,
      });
      if ("error" in result) setDmError(result.error);
      else {
        setDmResult("Queued and sending now.");
        setSlackId("");
        setDmMessage("");
      }
      router.refresh();
    } catch {
      setDmError("The direct DM request failed. Try again.");
    } finally {
      setDmBusy(false);
    }
  }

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

  return (
    <div className="space-y-8">
      <PageHeader
        title="Slack DMs"
        description="The welcome DM, plus personalized campaigns. The server sends on a 15-minute cron — closing this tab never stops a send. Opt-outs are final, except review results."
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
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <UserCheckIcon className="size-4" />
                  Welcome DM
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-baseline gap-2">
                  <span className="font-hc text-3xl">{counts.sent}</span>
                  <span className="text-sm text-muted-foreground">sent</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {counts.queued} waiting · {counts.failed} failed ·{" "}
                  {counts.unreachable} unreachable
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <UserCheckIcon className="size-4" />
                  Consent
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-baseline gap-2">
                  <span className="font-hc text-3xl">{counts.eligible}</span>
                  <span className="text-sm text-muted-foreground">can be messaged</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {counts.denied} opted out · never DM them
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <MegaphoneIcon className="size-4" />
                  Campaigns
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-baseline gap-2">
                  <span className="font-hc text-3xl">{campaignsActive}</span>
                  <span className="text-sm text-muted-foreground">sending now</span>
                </div>
                <Button
                  variant="link"
                  className="mt-1 h-auto p-0 text-sm"
                  render={<Link href="/admin/slack/campaigns" />}
                >
                  Open the campaign dashboard
                  <ArrowRightIcon className="size-4" />
                </Button>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Welcome DM</CardTitle>
                <CardDescription>
                  {allowlistCopy.title}: {allowlistCopy.description}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  <Row label="Queued" value={counts.queued} />
                  <Row label="Sent" value={counts.sent} />
                  <Row label="Failed" value={counts.failed} />
                  <Row label="Unreachable" value={counts.unreachable} />
                  <Row label="Skipped" value={counts.skipped} />
                  <Row label="Opted out" value={counts.denied} />
                </div>
                <Separator />
                {latestRun && (
                  <p className="text-xs text-muted-foreground">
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
                    {mode === "queue" ? "Queueing…" : "Queue missed sign-ups"}
                  </Button>
                  {counts.retryable > 0 && (
                    <Button onClick={requeue} disabled={busy} variant="outline">
                      <RotateCcwIcon className="size-4" />
                      {mode === "requeue"
                        ? "Retrying…"
                        : `Retry failed or stalled (${counts.retryable})`}
                    </Button>
                  )}
                  <Button onClick={resendToMe} disabled={busy} variant="outline">
                    {mode === "resend" ? "Sending…" : "Resend to me"}
                  </Button>
                  <Button onClick={sendNow} disabled={busy} variant="secondary">
                    <SendIcon className="size-4" />
                    {mode === "send" ? "Sending…" : `Send now (${counts.queued})`}
                  </Button>
                  <Button
                    onClick={stop}
                    disabled={mode !== "send"}
                    variant="outline"
                    className="text-destructive"
                  >
                    <BanIcon className="size-4" />
                    Stop
                  </Button>
                </div>
                <p role="status" aria-live="polite" className="min-h-5 text-sm">
                  {message}
                </p>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Preview
                  </p>
                  <p className="whitespace-pre-line text-sm">{previewText}</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <SparklesIcon className="size-4" />
                  Personalized campaigns
                </CardTitle>
                <CardDescription>
                  Write one message with{" "}
                  <code className="rounded bg-muted px-1">{`{name}`}</code> and
                  friends; it reaches a single audience. Queued → the server
                  sends it, a stop button aborts a live run.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {segments.map((segment) => (
                    <li key={segment.segment}>
                      <Button
                        variant="ghost"
                        className="h-auto w-full justify-between px-3 py-2.5"
                        render={
                          <Link
                            href={`/admin/slack/campaigns/new?segment=${segment.segment}`}
                          />
                        }
                      >
                        <span className="flex min-w-0 flex-col items-start gap-0.5">
                          <span className="text-sm font-medium">
                            {segment.label}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {segment.description}
                          </span>
                        </span>
                        <span className="font-hc text-lg">
                          {segment.count.toLocaleString()}
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
                <Button
                  className="mt-4 w-full"
                  render={<Link href="/admin/slack/campaigns" />}
                >
                  <PlayIcon className="size-4" />
                  Go to campaigns
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <SendIcon className="size-4" />
                Direct DM
              </CardTitle>
              <CardDescription>
                A one-off message to a specific Slack member, by their user id
                (e.g. U01ABC234DE). This bypasses the opt-out and the allowlist:
                use it for follow-ups that a campaign cannot target.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="direct-slack-id">Slack user id</Label>
                    <Input
                      id="direct-slack-id"
                      value={slackId}
                      onChange={(event) => setSlackId(event.target.value)}
                      placeholder="U01ABC234DE"
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="direct-message">Message</Label>
                    <Textarea
                      id="direct-message"
                      value={dmMessage}
                      onChange={(event) => setDmMessage(event.target.value)}
                      rows={4}
                      placeholder="Just a heads-up: …"
                    />
                  </div>
                  {dmError && (
                    <p role="alert" className="text-destructive text-sm">
                      {dmError}
                    </p>
                  )}
                  {dmResult && (
                    <p role="status" className="text-sm text-emerald-600">
                      {dmResult}
                    </p>
                  )}
                  <Button
                    onClick={sendDirect}
                    disabled={dmBusy || !slackId.trim() || !dmMessage.trim()}
                  >
                    <SendIcon className="size-4" />
                    {dmBusy ? "Sending…" : "Send direct DM"}
                  </Button>
                </div>
                {directDms.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Recent sends
                    </p>
                    <ul className="divide-y rounded-lg border">
                      {directDms.map((dm) => (
                        <li
                          key={dm.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-mono text-xs">
                              {dm.slackId}
                            </span>
                            <span className="block truncate text-muted-foreground">
                              {dm.message}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="text-xs text-muted-foreground">
                              {dm.createdAtLabel}
                            </span>
                            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                              {dm.status.toLowerCase()}
                              {dm.attempts > 0 && dm.status === "FAILED"
                                ? ` ×${dm.attempts}`
                                : ""}
                              {dm.errorCode ? ` · ${dm.errorCode}` : ""}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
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