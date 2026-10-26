"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SegmentPicker from "@/components/slack/SegmentPicker";
import CampaignMessageEditor, {
  type MessageMode,
} from "@/components/slack/CampaignMessageEditor";
import { campaignMessageProblems } from "@/lib/slack-campaigns";
import type { BuilderBlock } from "@/lib/slack-blocks";
import { updateCampaignAction } from "@/app/actions/slack-campaigns";

export type EditableCampaign = {
  id: string;
  name: string;
  message: string;
  segments: string[];
  blocks: BuilderBlock[];
};

export default function CampaignEditCard({
  campaign,
  options,
  onSaved,
}: {
  campaign: EditableCampaign;
  options: Array<{ segment: string; count: number }>;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(campaign.name);
  const [message, setMessage] = useState(campaign.message);
  const [segments, setSegments] = useState<string[]>(campaign.segments);
  const [blocks, setBlocks] = useState<BuilderBlock[]>(campaign.blocks);
  const [mode, setMode] = useState<MessageMode>(
    campaign.blocks.length > 0 ? "blocks" : "text",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (busy) return;
    setError(null);
    if (!name.trim()) {
      setError("Campaign needs a name.");
      return;
    }
    if (segments.length === 0) {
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
      const result = await updateCampaignAction(campaign.id, {
        name,
        message: mode === "text" ? message : "",
        segments,
        ...(mode === "blocks" ? { blocks } : {}),
      });
      if (result.error) setError(result.error);
      else {
        onSaved();
        router.refresh();
      }
    } catch {
      setError("Saving failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit draft</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="edit-name">Name</Label>
          <Input
            id="edit-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
          />
        </div>

        <div className="space-y-2">
          <Label>Audience</Label>
          <SegmentPicker
            options={options}
            selected={segments}
            onChange={setSegments}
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
        <Button onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save draft"}
        </Button>
      </CardContent>
    </Card>
  );
}
