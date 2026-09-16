"use client";

import { useActionState } from "react";
import { CheckIcon, XIcon } from "lucide-react";
import {
  reviewSubmissionAction,
  type ReviewFormState,
} from "@/app/actions/review";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export default function ReviewForm({
  submissionId,
  alreadyReviewed,
  defaultHours,
  defaultCredits,
}: {
  submissionId: string;
  alreadyReviewed: boolean;
  defaultHours: number | null;
  defaultCredits: number;
}) {
  const [state, action, pending] = useActionState<
    ReviewFormState,
    FormData
  >(reviewSubmissionAction, undefined);

  if (alreadyReviewed) {
    return (
      <div className="rounded-lg border bg-muted/40 p-4">
        <p className="text-sm font-medium">Already reviewed</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Credits can only be awarded once per submission.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="submissionId" value={submissionId} />

      <Field
        label="Tracked hours to award on"
        htmlFor="hoursOverride"
        optional
        description={`Defaults to the snapshot (${defaultHours ?? "none"}h → ${defaultCredits} credits). Set a lower value to deflate.`}
      >
        <Input
          id="hoursOverride"
          name="hoursOverride"
          type="number"
          min="0"
          step="0.01"
          defaultValue={defaultHours ?? ""}
          placeholder={defaultHours?.toString() ?? "No snapshot"}
          className="max-w-40"
        />
      </Field>

      <Field
        label="Reason for this decision"
        htmlFor="reviewReason"
        description="Shown to the student."
      >
        <Textarea
          id="reviewReason"
          name="reviewReason"
          rows={4}
          required
          placeholder="e.g. Solid build and the demo works — great docs too."
        />
      </Field>

      {(state?.error || state?.ok) && (
        <FormAlerts
          error={state?.error}
          ok={state?.ok ? "Review saved." : undefined}
        />
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="decision"
          value="ACCEPTED"
          disabled={pending}
        >
          <CheckIcon />
          {pending ? "Saving…" : `Accept — award ~${defaultCredits} credits`}
        </Button>
        <Button
          type="submit"
          name="decision"
          value="REJECTED"
          variant="destructive"
          disabled={pending}
        >
          <XIcon />
          Reject
        </Button>
      </div>
    </form>
  );
}
