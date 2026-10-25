"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConicalIcon, SendIcon, WandIcon } from "lucide-react";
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
  CAMPAIGN_MESSAGE_MAX_LENGTH,
  CAMPAIGN_VARIABLES,
  SEGMENT_DESCRIPTIONS,
  SEGMENT_LABELS,
  campaignMessageProblems,
  renderCampaignMessage,
} from "@/lib/slack-campaigns";
import { createCampaignAction, sendCampaignAction } from "@/app/actions/slack-campaigns";

export type SegmentOption = {
  segment: string;
  count: number;
  sample: {
    id: string;
    name: string;
    projectTitle: string | null;
    journalCount: number;
    daysSinceSignup: number;
  } | null;
};

export default function CampaignForm({
  enabled,
  options,
  initialSegment,
}: {
  enabled: boolean;
  options: SegmentOption[];
  initialSegment: string;
}) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [segment, setSegment] = useState(initialSegment);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problems = useMemo(() => campaignMessageProblems(message), [message]);
  const selected = options.find((option) => option.segment === segment);
  const sample = selected?.sample ?? null;

  const preview = useMemo(() => {
    const context = {
      name: sample?.name ?? "Sam",
      projectTitle: sample?.projectTitle ?? "your project",
      projectCount: sample ? 1 : 2,
      journalCount: sample?.journalCount ?? 0,
      daysSinceSignup: sample?.daysSinceSignup ?? 3,
    };
    return renderCampaignMessage(message || "…your message…", context);
  }, [message, sample]);

  function insertVariable(token: string) {
    const textarea = textareaRef.current;
    if (!textarea) {
      setMessage((current) => `${current}${current ? " " : ""}${token}`);
      return;
    }
    const start = textarea.selectionStart ?? message.length;
    const end = textarea.selectionEnd ?? message.length;
    const next = message.slice(0, start) + token + message.slice(end);
    setMessage(next);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.selectionStart = textarea.selectionEnd = start + token.length;
    });
  }

  async function save(withSend: boolean) {
    if (busy) return;
    setError(null);
    if (!name.trim()) {
      setError("Give the campaign a name.");
      return;
    }
    if (problems.length > 0) {
      setError(problems.join(" "));
      return;
    }
    setBusy(true);
    try {
      const result = await createCampaignAction({ name, message, segment });
      if (result.error) {
        setError(result.error);
        setBusy(false);
        return;
      }
      if (withSend) {
        const sent = await sendCampaignAction(result.id!);
        if (sent.error) setError(sent.error);
      }
      router.push(`/admin/slack/campaigns/${result.id}`);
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
            Set FEATURE_SLACK_OUTREACH=true, SLACK_BOT_TOKEN and
            SLACK_UPDATES_CHANNEL_ID to compose campaigns.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-3">
        <Card>
          <CardHeader>
            <CardTitle>Audience</CardTitle>
            <CardDescription>
              Pick who this message reaches. Everyone is all segments combined;
              opted out or unreachable users are excluded automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {options.map((option) => (
              <button
                key={option.segment}
                type="button"
                onClick={() => setSegment(option.segment)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                  segment === option.segment
                    ? "border-primary bg-primary/5"
                    : "hover:bg-muted"
                }`}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium">
                    {SEGMENT_LABELS[option.segment] ??
                      option.segment.replaceAll("_", " ")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {SEGMENT_DESCRIPTIONS[option.segment] ?? ""}
                  </span>
                </span>
                <span className="font-hc text-xl">
                  {option.count.toLocaleString()}
                </span>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Message</CardTitle>
            <CardDescription>
              Slack markdown works. Click a variable to drop it where the
              cursor is.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="campaign-name">Name</Label>
              <Input
                id="campaign-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Day 3 nudge — journal your project"
                maxLength={120}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="campaign-message">Message</Label>
              <Textarea
                id="campaign-message"
                ref={textareaRef}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Hey {name}! Your project is off to a great start…"
                rows={10}
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {CAMPAIGN_VARIABLES.map((variable) => (
                  <button
                    key={variable.token}
                    type="button"
                    onClick={() => insertVariable(variable.token)}
                    className="rounded-md border px-2 py-1 text-xs font-mono text-muted-foreground transition-colors hover:bg-muted"
                    title={variable.label}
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
            {problems.length > 0 && (
              <ul className="space-y-1 text-sm text-destructive">
                {problems.map((problem) => (
                  <li key={problem}>• {problem}</li>
                ))}
              </ul>
            )}
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                onClick={() => save(false)}
                disabled={busy}
              >
                {busy ? "Saving…" : "Save draft"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => save(true)}
                disabled={busy}
              >
                <SendIcon className="size-4" />
                {busy ? "Sending…" : "Save and send"}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  setMessage(
                    "Hey {name}, we'd love to see more of ".concat(
                      "your project on here. Journal about ".concat(
                        "{projectTitle} today and keep the streak going!",
                      ),
                    ),
                  )
                }
              >
                <WandIcon className="size-4" />
                Use a starter
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Sending runs on the server: this tab can close, the cron keeps
              draining, and the stop button on the campaign page halts it.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="lg:col-span-2">
        <Card className="sticky top-20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FlaskConicalIcon className="size-4" />
              Preview
            </CardTitle>
            <CardDescription>
              Rendered for a real member of{" "}
              <span className="font-medium">
                {segment.replaceAll("_", " ")}
              </span>
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {sample ? (
              <p className="text-xs text-muted-foreground">
                Sample member: <strong>{sample.name}</strong>
                {sample.projectTitle
                  ? ` · most recent project "${sample.projectTitle}"`
                  : ""}
                {sample.journalCount > 0
                  ? ` · ${sample.journalCount} journal${sample.journalCount === 1 ? "" : "s"}`
                  : ""}
                {sample.daysSinceSignup > 0
                  ? ` · ${sample.daysSinceSignup} days in`
                  : ""}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {selected?.count
                  ? "Loading a sample member…"
                  : "Nobody is in this segment right now. Pick another audience."}
              </p>
            )}
            <div className="rounded-lg border bg-muted/30 p-4">
              <p className="whitespace-pre-line text-sm leading-relaxed">
                {preview}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-md border border-destructive/50 bg-white px-2 py-1 text-xs text-destructive"
                >
                  Stop update DMs
                </button>
                <span className="text-xs text-muted-foreground">
                  (this footer is added automatically)
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}