import Link from "next/link";
import StatusBadge from "@/components/console/status-badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  AttentionFinding,
  AttentionPanelResult,
} from "@/lib/services/admin-attention-panel";
import { projectToolsHref } from "@/lib/services/attentionHours";
import LocalDate, { numericDateTime } from "@/components/console/local-date";

function CheckedLabel({ checkedAt }: { checkedAt: string }) {
  if (Number.isNaN(Date.parse(checkedAt))) return "Checked just now";
  return (
    <>
      Checked <LocalDate value={checkedAt} options={numericDateTime} />
    </>
  );
}

function FindingRow({ finding }: { finding: AttentionFinding }) {
  return (
    <li className="flex flex-col gap-2 border-b border-govuk-border py-4 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-2xl leading-none font-semibold tabular-nums">
            {finding.count}
          </span>
          <span className="text-sm font-medium">{finding.label}</span>
          <StatusBadge
            variant={finding.severity === "urgent" ? "error" : "default"}
            label={
              finding.severity === "urgent" ? "Needs a person" : "Worth knowing"
            }
          />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{finding.detail}</p>
      </div>
      {/* the pages behind the other findings live in thesis now */}
      {finding.href === projectToolsHref && (
        <Link
          href={finding.href}
          className="inline-flex min-h-11 shrink-0 items-center self-start text-sm font-medium underline underline-offset-4 hover:no-underline"
        >
          {finding.linkLabel}
        </Link>
      )}
    </li>
  );
}

export default function AttentionPanel({
  result,
}: {
  result: AttentionPanelResult;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {result.allClear ? "All clear" : "Needs attention"}
        </CardTitle>
        <CardDescription>{result.headline}</CardDescription>
      </CardHeader>
      <CardContent>
        {result.allClear ? (
          <p className="text-sm text-muted-foreground">
            Every check is clean. No approval paid nothing, every approved
            submission reached Unified, no balance disagrees with its own credit
            history, and the log has no blocked access attempts.{" "}
            <CheckedLabel checkedAt={result.checkedAt} />.
          </p>
        ) : (
          <>
            <ul role="list">
              {result.findings.map((finding) => (
                <FindingRow key={finding.id} finding={finding} />
              ))}
            </ul>
            <p className="mt-4 text-xs text-muted-foreground">
              <CheckedLabel checkedAt={result.checkedAt} />.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
