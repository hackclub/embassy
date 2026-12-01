import Link from "next/link";
import { CircleCheckIcon } from "lucide-react";
import StatusBadge from "@/components/console/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OperationsStatus } from "./operationsStatus";

function relativeTime(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export default function ProblemsCard({ problems }: { problems: OperationsStatus["problems"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent failures</CardTitle>
        <CardDescription>Handoffs and emails that did not go through.</CardDescription>
      </CardHeader>
      <CardContent>
        {problems.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-10 text-center">
            <CircleCheckIcon className="size-6 text-status-success-dot" />
            <p className="text-sm font-medium">Nothing has failed</p>
            <p className="text-xs text-muted-foreground">
              Unified handoffs and email deliveries are all clean.
            </p>
          </div>
        ) : (
          <ul role="list" className="divide-y">
            {problems.map((problem) => (
              <li key={problem.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                <StatusBadge variant="error" label={problem.kind} />
                <div className="min-w-0 flex-1">
                  {problem.href ? (
                    <Link
                      href={problem.href}
                      className="block truncate text-sm font-medium underline-offset-4 hover:underline"
                    >
                      {problem.title}
                    </Link>
                  ) : (
                    <p className="truncate text-sm font-medium first-letter:uppercase">
                      {problem.title}
                    </p>
                  )}
                  <p className="line-clamp-2 text-xs text-muted-foreground">{problem.detail}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {relativeTime(problem.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
