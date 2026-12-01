"use client";

import { useActionState } from "react";
import { PlayIcon } from "lucide-react";
import { processEmailQueueAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import FormAlerts from "@/components/console/form-alerts";

export default function EmailQueuePanel() {
  const [state, formAction, pending] = useActionState(
    processEmailQueueAction,
    undefined,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email queue</CardTitle>
        <CardDescription>
          Retry pending and failed delivery attempts (up to 3 per message).
        </CardDescription>
        <CardAction>
          <form action={formAction}>
            <Button type="submit" variant="outline" size="sm" disabled={pending}>
              <PlayIcon />
              {pending ? "Running…" : "Run queue now"}
            </Button>
          </form>
        </CardAction>
      </CardHeader>
      {(state?.error || state?.ok) && (
        <CardContent>
          <FormAlerts error={state?.error} ok={state?.ok} />
        </CardContent>
      )}
    </Card>
  );
}
