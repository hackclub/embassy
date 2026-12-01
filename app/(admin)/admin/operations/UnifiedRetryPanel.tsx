"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCwIcon } from "lucide-react";
import { pushPendingUnifiedBatchAction } from "@/app/actions/admin-projects";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type RetryProgress = {
  pushed: number;
  failed: number;
  failures: Array<{ id: string; title: string; error: string }>;
};

function plural(count: number, one: string, many: string) {
  return count === 1 ? one : many;
}

export default function UnifiedRetryPanel({
  pending,
  configured,
}: {
  pending: number;
  configured: boolean;
}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<RetryProgress | null>(null);

  async function run() {
    setRunning(true);
    setError(null);
    setProgress({ pushed: 0, failed: 0, failures: [] });

    let cursor: string | null = null;
    let pushed = 0;
    let failed = 0;
    const failures: RetryProgress["failures"] = [];

    try {
      for (;;) {
        const batch = await pushPendingUnifiedBatchAction(cursor);
        if (!batch.ok) {
          setError(batch.error);
          break;
        }
        pushed += batch.pushed;
        failed += batch.failed;
        failures.push(...batch.failures);
        setProgress({ pushed, failed, failures });
        if (
          !batch.hasMore ||
          !batch.nextCursor ||
          batch.nextCursor === cursor
        ) {
          break;
        }
        cursor = batch.nextCursor;
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "The bulk push stopped unexpectedly.",
      );
    } finally {
      setRunning(false);
      router.refresh();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Unified handoff</CardTitle>
        <CardDescription>
          {pending === 0
            ? "Every approved submission has reached Unified."
            : `${pending} approved ${plural(pending, "submission has", "submissions have")} not reached Unified yet.`}
        </CardDescription>
        <CardAction>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={run}
            disabled={!configured || pending === 0 || running}
            title={
              configured
                ? undefined
                : "Set FEATURE_UNIFIED=true with the Airtable key and base id"
            }
          >
            <RefreshCwIcon className={running ? "animate-spin" : undefined} />
            {running ? "Pushing…" : `Push all ${pending}`}
          </Button>
        </CardAction>
      </CardHeader>
      {(error || progress) && (
        <CardContent className="space-y-2">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {progress && (
            <p className="text-sm text-muted-foreground">
              Pushed {progress.pushed}, failed {progress.failed}.
            </p>
          )}
          {progress && progress.failures.length > 0 && (
            <ul className="space-y-1 text-sm" role="list">
              {progress.failures.map((failure) => (
                <li key={failure.id}>
                  <span className="font-medium">{failure.title}</span>:{" "}
                  {failure.error}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      )}
    </Card>
  );
}
