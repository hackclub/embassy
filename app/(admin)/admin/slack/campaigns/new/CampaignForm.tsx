"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckIcon,
  ChevronDownIcon,
  FlaskConicalIcon,
  SendIcon,
  UsersIcon,
  WandIcon,
} from "lucide-react";
import { cn } from "cn";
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
  ALL_SEGMENT,
  CAMPAIGN_MESSAGE_MAX_LENGTH,
  CAMPAIGN_VARIABLES,
  SEGMENT_LABELS,
  SEGMENTS,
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
  initialSegments,
}: {
  enabled: boolean;
  options: SegmentOption[];
  initialSegments: string[];
}) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<string[]>(initialSegments);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const countBy = useMemo(
    () => new Map(options.map((option) => [option.segment, option.count])),
    [options],
  );
  const everyoneSelected = selected.length === SEGMENTS.length;
  const selectedCount = everyoneSelected
    ? (countBy.get(ALL_SEGMENT) ?? 0)
    : selected.reduce((sum, segment) => sum + (countBy.get(segment) ?? 0), 0);

  const sampleOption = useMemo(
    () =>
      options.find(
        (option) => selected.includes(option.segment) && option.sample !== null,
      ) ?? options.find((option) => option.segment === ALL_SEGMENT),
    [options, selected],
  );
  const sample = sampleOption?.sample ?? null;

  const problems = useMemo(() => campaignMessageProblems(message), [message]);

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

  function toggle(segment: string) {
    if (selected.includes(segment)) {
      setSelected(selected.filter((value) => value !== segment));
    } else {
      setSelected([...selected, segment]);
    }
  }

  function toggleEveryone() {
    setSelected(everyoneSelected ? [] : [...SEGMENTS]);
  }

  function selectedLabel(): string {
    if (selected.length === 0) return "No segments";
    if (everyoneSelected) return "Everyone";
    const labels = selected.map((segment) => SEGMENT_LABELS[segment] ?? segment);
    return labels.length <= 2
      ? labels.join(" & ")
      : `${labels.length} segments`;
  }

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
    if (selected.length === 0) {
      setError("Pick at least one audience segment.");
      return;
    }
    if (problems.length > 0) {
      setError(problems.join(" "));
      return;
    }
    setBusy(true);
    try {
      const result = await createCampaignAction({
        name,
        message,
        segments: selected,
      });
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
            <CardTitle className="flex items-center gap-2">
              <UsersIcon className="size-4" />
              Audience
            </CardTitle>
            <CardDescription>
              Toggle which segments this message reaches. Everyone is all
              segments combined; opted-out and unreachable users are excluded
              automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                aria-expanded={open}
                className={cn(
                  "flex h-10 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-sm transition-colors",
                  open ? "border-primary bg-primary/5" : "hover:bg-muted",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="font-medium">{selectedLabel()}</span>
                  <span className="font-hc text-lg">
                    {selectedCount.toLocaleString()}
                  </span>
                </span>
                <ChevronDownIcon
                  className={cn("size-4 shrink-0", open && "rotate-180")}
                />
              </button>
              {open && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute left-0 right-0 z-50 mt-1 rounded-lg border bg-popover p-2 shadow-md">
                    <button
                      type="button"
                      onClick={toggleEveryone}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                    >
                      <span
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded border bg-transparent",
                          everyoneSelected &&
                            "border-primary bg-primary text-primary-foreground",
                        )}
                      >
                        {everyoneSelected && <CheckIcon className="size-3" />}
                      </span>
                      <span className="font-medium">Everyone</span>
                      <span className="ml-auto font-hc text-base">
                        {(countBy.get(ALL_SEGMENT) ?? 0).toLocaleString()}
                      </span>
                    </button>
                    <div className="my-1 border-t" />
                    {SEGMENTS.map((segment) => {
                      const checked = selected.includes(segment);
                      return (
                        <button
                          key={segment}
                          type="button"
                          onClick={() => toggle(segment)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                        >
                          <span
                            className={cn(
                              "flex size-4 shrink-0 items-center justify-center rounded border bg-transparent",
                              checked &&
                                "border-primary bg-primary text-primary-foreground",
                            )}
                          >
                            {checked && <CheckIcon className="size-3" />}
                          </span>
                          <span className="font-medium">
                            {SEGMENT_LABELS[segment] ?? segment}
                          </span>
                          <span className="ml-auto font-hc text-base">
                            {(countBy.get(segment) ?? 0).toLocaleString()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {selectedCount.toLocaleString()} member
              {selectedCount === 1 ? "" : "s"} will receive the message.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Message</CardTitle>
            <CardDescription>
              Slack markdown works. Click a variable to drop it where the
              cursor is, or type it directly.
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
              <Button onClick={() => save(false)} disabled={busy}>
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
              Rendered for a real member of the selected audience.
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
                {selectedCount > 0
                  ? "Loading a sample member…"
                  : "Nobody is selected. Pick an audience."}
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