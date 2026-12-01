"use client";

import { useActionState } from "react";
import { RefreshCwIcon } from "lucide-react";
import { syncAirtableAction } from "@/app/actions/admin";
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

export default function AirtableMirrorPanel({
  configured,
}: {
  configured: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    syncAirtableAction,
    undefined,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Airtable mirror</CardTitle>
        <CardDescription>
          {configured
            ? "Push the latest program data into the Airtable base."
            : "Not configured. Set FEATURE_AIRTABLE with an API key and base id to turn it on."}
        </CardDescription>
        <CardAction>
          <form action={formAction}>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={pending || !configured}
              title={
                configured
                  ? undefined
                  : "Set FEATURE_AIRTABLE=true with API key + base id"
              }
            >
              <RefreshCwIcon />
              {pending ? "Syncing…" : "Sync now"}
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
