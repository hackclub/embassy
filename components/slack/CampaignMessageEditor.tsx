"use client";

import { LinkIcon } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import BlockComposer from "@/components/slack/BlockComposer";
import {
  CAMPAIGN_MESSAGE_MAX_LENGTH,
  CAMPAIGN_VARIABLES,
  campaignMessageProblems,
} from "@/lib/slack-campaigns";
import type { BuilderBlock } from "@/lib/slack-blocks";

export type MessageMode = "text" | "blocks";

export default function CampaignMessageEditor({
  mode,
  onModeChange,
  message,
  onMessageChange,
  blocks,
  onBlocksChange,
}: {
  mode: MessageMode;
  onModeChange: (mode: MessageMode) => void;
  message: string;
  onMessageChange: (message: string) => void;
  blocks: BuilderBlock[];
  onBlocksChange: (blocks: BuilderBlock[]) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const problems = mode === "text" ? campaignMessageProblems(message) : [];

  function insertVariable(token: string) {
    const textarea = textareaRef.current;
    if (!textarea || mode !== "text") {
      onMessageChange(message ? `${message} ${token}` : token);
      return;
    }
    const start = textarea.selectionStart ?? message.length;
    const end = textarea.selectionEnd ?? message.length;
    onMessageChange(message.slice(0, start) + token + message.slice(end));
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.selectionStart = textarea.selectionEnd = start + token.length;
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>{mode === "text" ? "Message" : "Blocks"}</Label>
        <div className="flex gap-1">
          <Button
            type="button"
            size="sm"
            variant={mode === "text" ? "secondary" : "ghost"}
            onClick={() => onModeChange("text")}
          >
            Text
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "blocks" ? "secondary" : "ghost"}
            onClick={() => onModeChange("blocks")}
          >
            Blocks
          </Button>
        </div>
      </div>

      {mode === "text" ? (
        <>
          <Textarea
            ref={textareaRef}
            value={message}
            onChange={(event) => onMessageChange(event.target.value)}
            placeholder="Hey {name}! Your project is off to a great start…"
            rows={9}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {CAMPAIGN_VARIABLES.map((variable) => (
              <button
                key={variable.token}
                type="button"
                onClick={() => insertVariable(variable.token)}
                className="rounded-md border px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:bg-muted"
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
          {problems.length > 0 && (
            <ul className="space-y-1 text-sm text-destructive">
              {problems.map((problem) => (
                <li key={problem}>• {problem}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <LinkIcon className="size-3.5" />
            Variables like <code>{"{name}"}</code> work in block text too.
          </p>
          <BlockComposer blocks={blocks} onChange={onBlocksChange} />
        </>
      )}
    </div>
  );
}
