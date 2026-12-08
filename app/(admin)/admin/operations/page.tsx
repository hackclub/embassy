import { CloudUploadIcon, DatabaseIcon, MailIcon, SparklesIcon } from "lucide-react";
import { requireAdminPage } from "@/lib/guards";
import { isAirtableConfigured } from "@/lib/airtable";
import { isUnifiedEnabled } from "@/lib/unified";
import PageHeader from "@/components/console/page-header";
import MetricTile from "@/components/console/MetricTile";
import AirtableMirrorPanel from "./AirtableMirrorPanel";
import EmailQueuePanel from "./EmailQueuePanel";
import ProblemsCard from "./ProblemsCard";
import UnifiedRetryPanel from "./UnifiedRetryPanel";
import ZineBonusPanel from "./ZineBonusPanel";
import AriHitRateTiles from "./AriHitRateTiles";
import { loadOperationsStatus } from "./operationsStatus";

function lastPushLabel(iso: string | null): string {
  if (!iso) return "nothing pushed yet";
  return `last push ${new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`;
}

export default async function AdminOperationsPage() {
  await requireAdminPage();

  const status = await loadOperationsStatus();
  const unifiedConfigured = isUnifiedEnabled();
  const airtableConfigured = isAirtableConfigured();

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title="Operations"
        description="Health of the handoffs and jobs that run behind the program, and the switches that change payouts."
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricTile
          label="Waiting for Unified"
          value={status.unified.pending}
          hint={
            status.unified.errors > 0
              ? `${status.unified.errors} failed · ${lastPushLabel(status.unified.lastPushAt)}`
              : lastPushLabel(status.unified.lastPushAt)
          }
          icon={CloudUploadIcon}
          tone={status.unified.errors > 0 ? "danger" : status.unified.pending > 0 ? "warning" : "success"}
        />
        <MetricTile
          label="Email queue"
          value={status.email.pending}
          hint={`${status.email.failed} failed · ${status.email.sentToday} sent in 24h`}
          icon={MailIcon}
          tone={status.email.failed > 0 ? "danger" : status.email.pending > 0 ? "warning" : "success"}
        />
        <MetricTile
          label="Airtable mirror"
          value={airtableConfigured ? "Connected" : "Off"}
          hint={airtableConfigured ? "syncs on demand" : "not configured here"}
          icon={DatabaseIcon}
          tone={airtableConfigured ? "success" : "default"}
        />
        <MetricTile
          label="Zine bonus"
          value={status.zineBonusEnabled ? "On" : "Off"}
          hint={status.zineBonusEnabled ? "valid zines earn extra stamps" : "base rate only"}
          icon={SparklesIcon}
        />
      </div>

      <AriHitRateTiles recent={status.ariHitRate.recent} allTime={status.ariHitRate.allTime} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_28rem]">
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-muted-foreground">Run now</h2>
          <UnifiedRetryPanel pending={status.unified.pending} configured={unifiedConfigured} />
          <EmailQueuePanel />
          <AirtableMirrorPanel configured={airtableConfigured} />
          <h2 className="pt-3 text-sm font-medium text-muted-foreground">Program switches</h2>
          <ZineBonusPanel enabled={status.zineBonusEnabled} />
        </section>
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-muted-foreground">Problems</h2>
          <ProblemsCard problems={status.problems} />
        </section>
      </div>
    </div>
  );
}
