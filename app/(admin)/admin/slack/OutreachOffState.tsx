import { MegaphoneIcon } from "lucide-react";
import EmptyState from "@/components/console/EmptyState";

const steps = [
  "Pick an audience, such as makers who never started or shipped makers.",
  "Write one message. Opted-out users are always excluded.",
  "The server sends on a 15-minute cron, and every campaign keeps a stop button.",
];

export default function OutreachOffState({ what }: { what: string }) {
  return (
    <EmptyState
      icon={MegaphoneIcon}
      title="Slack outreach is off"
      description={
        <>
          Set{" "}
          <code className="font-mono text-xs">FEATURE_SLACK_OUTREACH=true</code>
          , <code className="font-mono text-xs">SLACK_BOT_TOKEN</code>,{" "}
          <code className="font-mono text-xs">SLACK_SIGNING_SECRET</code> and{" "}
          <code className="font-mono text-xs">SLACK_UPDATES_CHANNEL_ID</code> to{" "}
          {what}.
        </>
      }
    >
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </EmptyState>
  );
}
