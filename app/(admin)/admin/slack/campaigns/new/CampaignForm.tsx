"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConicalIcon, SendIcon, UsersIcon, WandIcon } from "lucide-react";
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
import SegmentPicker from "@/components/slack/SegmentPicker";
import CampaignMessageEditor, {
  type MessageMode,
} from "@/components/slack/CampaignMessageEditor";
import BlockPreview from "@/components/slack/BlockPreview";
import TextPreview from "@/components/slack/TextPreview";
import {
  ALL_SEGMENT,
  campaignMessageProblems,
  renderCampaignBlocks,
  renderCampaignMessage,
} from "@/lib/slack-campaigns";
import type { BuilderBlock } from "@/lib/slack-blocks";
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
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [mode, setMode] = useState<MessageMode>("text");
  const [blocks, setBlocks] = useState<BuilderBlock[]>([]);
  const [selected, setSelected] = useState<string[]>(initialSegments);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sampleOption = useMemo(
    () =>
      options.find(
        (option) => selected.includes(option.segment) && option.sample !== null,
      ) ?? options.find((option) => option.segment === ALL_SEGMENT),
    [options, selected],
  );
  const sample = sampleOption?.sample ?? null;

  const context = useMemo(
    () => ({
      name: sample?.name ?? "Sam",
      projectTitle: sample?.projectTitle ?? "your project",
      projectCount: sample ? 1 : 2,
      journalCount: sample?.journalCount ?? 0,
      daysSinceSignup: sample?.daysSinceSignup ?? 3,
    }),
    [sample],
  );

  const preview = useMemo(
    () => renderCampaignMessage(message || "…your message…", context),
    [message, context],
  );
  const previewBlocks = useMemo(
    () => renderCampaignBlocks(blocks, context),
    [blocks, context],
  );

  async function save(withSend: boolean) {
    if (busy) return;
    setError(null);
    if (!name.trim()) {
      setError("Give the campaign a name.");
      return;
    }
    if (selected.length === 0) {
      setError("Pick at least one audience.");
      return;
    }
    if (mode === "text") {
      const problems = campaignMessageProblems(message);
      if (problems.length > 0) {
        setError(problems.join(" "));
        return;
      }
    } else if (blocks.length === 0) {
      setError("Add at least one block.");
      return;
    }

    setBusy(true);
    try {
      const result = await createCampaignAction({
        name,
        message: mode === "text" ? message : "",
        segments: selected,
        ...(mode === "blocks" ? { blocks } : {}),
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
              Toggle which categories this message reaches. Opted-out and
              unreachable users are excluded automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <SegmentPicker
              options={options}
              selected={selected}
              onChange={setSelected}
            />
            <p className="text-xs text-muted-foreground">
              {selected.length === 0
                ? "Nobody is selected yet."
                : "One message per person in the selected categories."}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Message</CardTitle>
            <CardDescription>
              Slack markdown works. Variables personalize each send.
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

            <CampaignMessageEditor
              mode={mode}
              onModeChange={setMode}
              message={message}
              onMessageChange={setMessage}
              blocks={blocks}
              onBlocksChange={setBlocks}
            />

            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => save(false)} disabled={busy}>
                {busy ? "Saving…" : "Save draft"}
              </Button>
              <Button variant="secondary" onClick={() => save(true)} disabled={busy}>
                <SendIcon className="size-4" />
                {busy ? "Sending…" : "Save and send"}
              </Button>
              {mode === "text" && (
                <Button
                  variant="outline"
                  onClick={() =>
                    setMessage(
                      "Hey {name}, we'd love to see more of your project on here. " +
                        "Journal about {projectTitle} today and keep the streak going!",
                    )
                  }
                >
                  <WandIcon className="size-4" />
                  Use a starter
                </Button>
              )}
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
                {selected.length > 0
                  ? "Loading a sample member…"
                  : "Nobody is selected. Pick an audience."}
              </p>
            )}
            {mode === "blocks" ? (
              <BlockPreview blocks={previewBlocks} />
            ) : (
              <div className="rounded-lg border bg-muted/30 p-4">
                <TextPreview text={preview} className="text-sm leading-relaxed" />
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              A “Stop update DMs” button is appended automatically.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
