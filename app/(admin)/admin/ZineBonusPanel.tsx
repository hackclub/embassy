"use client";

import { useActionState } from "react";
import { setZineBonusEnabledAction } from "@/app/actions/admin";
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

export default function ZineBonusPanel({ enabled }: { enabled: boolean }) {
  const [state, formAction, pending] = useActionState(setZineBonusEnabledAction, undefined);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Zine bonus payouts</CardTitle>
        <CardDescription>
          {enabled
            ? "On: approved ships the reviewer marks as a valid zine earn the extra stamps per hour."
            : "Off: approvals pay the base rate only, even with a zine."}
        </CardDescription>
        <CardAction>
          <form action={formAction}>
            <input type="hidden" name="enabled" value={String(!enabled)} />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              role="switch"
              aria-checked={enabled}
              disabled={pending}
            >
              {pending ? "Saving…" : enabled ? "Turn off" : "Turn on"}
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
