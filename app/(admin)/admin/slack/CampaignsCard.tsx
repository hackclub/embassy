import Link from "next/link";
import { PlayIcon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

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
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SparklesIcon className="size-4" />
          Personalized campaigns
        </CardTitle>
        <CardDescription>
          Write one message with{" "}
          <code className="rounded bg-muted px-1">{`{name}`}</code> and friends;
          it reaches a single audience. Queued → the server sends it, a stop
          button aborts a live run.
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
                  <Link href={`/admin/slack/campaigns/new?segment=${segment.segment}`} />
                }
              >
                <span className="flex min-w-0 flex-col items-start gap-0.5">
                  <span className="text-sm font-medium">{segment.label}</span>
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
        <Button className="mt-4 w-full" render={<Link href="/admin/slack/campaigns" />}>
          <PlayIcon className="size-4" />
          Go to campaigns
        </Button>
      </CardContent>
    </Card>
  );
}
