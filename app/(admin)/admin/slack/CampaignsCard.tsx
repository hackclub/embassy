"use client";

import Link from "next/link";
import { useState } from "react";
import { PenLineIcon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import SegmentPicker from "@/components/slack/SegmentPicker";
import { ALL_SEGMENT } from "@/lib/slack-campaigns";

export type SegmentView = {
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

export default function CampaignsCard({ segments }: { segments: SegmentView[] }) {
  const [selected, setSelected] = useState<string[]>([ALL_SEGMENT]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SparklesIcon className="size-4" />
          Personalized campaigns
        </CardTitle>
        <CardDescription>
          Pick the categories to target, then write one message with{" "}
          <code className="rounded bg-muted px-1">{`{name}`}</code> and friends, or
          compose it with blocks.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <SegmentPicker
          options={segments.map((segment) => ({
            segment: segment.segment,
            count: segment.count,
          }))}
          selected={selected}
          onChange={setSelected}
        />
        <Button
          className="w-full"
          disabled={selected.length === 0}
          render={
            <Link
              href={`/admin/slack/campaigns/new?segments=${selected.join(",")}`}
            />
          }
        >
          <PenLineIcon className="size-4" />
          Compose campaign
        </Button>
        <Button
          variant="ghost"
          className="w-full"
          render={<Link href="/admin/slack/campaigns" />}
        >
          Manage campaigns
        </Button>
      </CardContent>
    </Card>
  );
}
