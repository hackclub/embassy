"use client";

import { HashIcon, SendIcon, UserIcon } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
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
import BlockComposer from "@/components/slack/BlockComposer";
import BlockPreview from "@/components/slack/BlockPreview";
import TextPreview from "@/components/slack/TextPreview";
import { sendDirectDmAction } from "@/app/actions/slack-direct";
import { sendChannelPostAction } from "@/app/actions/slack-channel";
import type { BuilderBlock } from "@/lib/slack-blocks";

export type DirectDmView = {
  id: string;
  slackId: string;
  message: string;
  status: string;
  attempts: number;
  errorCode: string | null;
  createdAtLabel: string;
};

export type ChannelPostView = {
  id: string;
  channelId: string;
  message: string;
  status: string;
  attempts: number;
  errorCode: string | null;
  createdAtLabel: string;
};

type Target = "channel" | "dm";
type Mode = "text" | "blocks";

export default function SendMessageCard({
  defaultChannelId,
  directDms,
  channelPosts,
}: {
  defaultChannelId: string;
  directDms: DirectDmView[];
  channelPosts: ChannelPostView[];
}) {
  const router = useRouter();
  const [target, setTarget] = useState<Target>("channel");
  const [mode, setMode] = useState<Mode>("text");
  const [channelId, setChannelId] = useState(defaultChannelId);
  const [slackId, setSlackId] = useState("");
  const [text, setText] = useState("");
  const [blocks, setBlocks] = useState<BuilderBlock[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const ready =
    target === "channel" ? channelId.trim().length > 0 : slackId.trim().length > 0;
  const hasContent = mode === "text" ? text.trim().length > 0 : blocks.length > 0;

  async function send() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const payload = {
        message: mode === "text" ? text : "",
        ...(mode === "blocks" ? { blocks } : {}),
      };
      const response =
        target === "channel"
          ? await sendChannelPostAction({ channelId, ...payload })
          : await sendDirectDmAction({ slackId, ...payload });

      if ("error" in response) {
        setError(response.error);
      } else {
        setResult(
          target === "channel"
            ? "Queued and posting now. The cron retries anything that fails."
            : "Queued and sending now. Opt-outs are still respected.",
        );
        setText("");
      }
      router.refresh();
    } catch {
      setError("The send request failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const recent = target === "channel" ? channelPosts : directDms;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SendIcon className="size-4" />
          Send a message
        </CardTitle>
        <CardDescription>
          Post to a channel or DM one person. Channel posts skip the opt-out and
          allowlist; direct DMs still respect both.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={target === "channel" ? "secondary" : "ghost"}
            onClick={() => setTarget("channel")}
          >
            <HashIcon className="size-4" />
            Channel
          </Button>
          <Button
            type="button"
            size="sm"
            variant={target === "dm" ? "secondary" : "ghost"}
            onClick={() => setTarget("dm")}
          >
            <UserIcon className="size-4" />
            Direct DM
          </Button>
          <span className="mx-1 h-7 w-px bg-border" />
          <Button
            type="button"
            size="sm"
            variant={mode === "text" ? "secondary" : "ghost"}
            onClick={() => setMode("text")}
          >
            Text
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "blocks" ? "secondary" : "ghost"}
            onClick={() => setMode("blocks")}
          >
            Blocks
          </Button>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            {target === "channel" ? (
              <div className="space-y-1.5">
                <Label htmlFor="channel-id">Channel id</Label>
                <Input
                  id="channel-id"
                  value={channelId}
                  onChange={(event) => setChannelId(event.target.value)}
                  placeholder="C01ABC234DE"
                  className="font-mono"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="slack-id">Slack user id</Label>
                <Input
                  id="slack-id"
                  value={slackId}
                  onChange={(event) => setSlackId(event.target.value)}
                  placeholder="U01ABC234DE"
                  className="font-mono"
                />
              </div>
            )}

            {mode === "text" ? (
              <div className="space-y-1.5">
                <Label htmlFor="message-text">Message</Label>
                <Textarea
                  id="message-text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={8}
                  placeholder="Just a heads-up: …"
                />
              </div>
            ) : (
              <BlockComposer blocks={blocks} onChange={setBlocks} />
            )}

            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            {result && (
              <p role="status" className="text-sm text-emerald-600">
                {result}
              </p>
            )}
            <Button onClick={send} disabled={busy || !ready || !hasContent}>
              <SendIcon className="size-4" />
              {busy ? "Sending…" : "Send"}
            </Button>
          </div>

          <div className="space-y-3">
            {mode === "blocks" ? (
              <BlockPreview blocks={blocks} />
            ) : (
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Preview
                </p>
                <TextPreview
                  text={text}
                  className="text-sm"
                  emptyLabel="Your message lands here."
                />
              </div>
            )}

            {recent.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Recent {target === "channel" ? "channel posts" : "DMs"}
                </p>
                <ul className="divide-y rounded-lg border">
                  {recent.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-xs">
                          {"channelId" in item ? item.channelId : item.slackId}
                        </span>
                        <span className="block truncate text-muted-foreground">
                          {item.message}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="text-xs text-muted-foreground">
                          {item.createdAtLabel}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                          {item.status.toLowerCase()}
                          {item.attempts > 0 && item.status === "FAILED"
                            ? ` ×${item.attempts}`
                            : ""}
                          {item.errorCode ? ` · ${item.errorCode}` : ""}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
