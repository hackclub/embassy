"use client";

import { useActionState } from "react";
import { adjustCreditsAction, type AdminFormState } from "@/app/actions/admin";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function AdjustCreditsForm({
  userId,
  balance,
}: {
  userId: string;
  balance: number;
}) {
  const [state, formAction, pending] = useActionState<
    AdminFormState,
    FormData
  >(adjustCreditsAction, undefined);

  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">
        Current balance:{" "}
        <span className="text-2xl font-semibold tabular-nums text-foreground">
          {balance}
        </span>{" "}
        credits
      </p>
      <form action={formAction} className="space-y-4" noValidate>
        <input type="hidden" name="userId" value={userId} />
        <div className="space-y-1.5">
          <Label htmlFor="credit-amount">Amount</Label>
          <Input
            id="credit-amount"
            name="amount"
            type="number"
            step="1"
            required
            placeholder="e.g. 25 or -10"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="credit-description">Reason</Label>
          <Input
            id="credit-description"
            name="description"
            type="text"
            required
            placeholder="e.g. free swag, refund, contest prize"
          />
        </div>
        {(state?.error || state?.ok) && (
          <FormAlerts error={state?.error} ok={state?.ok} />
        )}
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Applying…" : "Apply credits"}
        </Button>
      </form>
    </div>
  );
}
