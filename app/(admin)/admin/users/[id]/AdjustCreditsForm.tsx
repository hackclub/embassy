"use client";

import { useActionState, useRef, useState } from "react";
import { adjustCreditsAction, type AdminFormState } from "@/app/actions/admin";
import { ConfirmDialog } from "@/components/console/confirm-action";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Mirrors the server's `adjustCreditsSchema` for the preview only — the action
 * revalidates everything, so this decides whether there is a sensible
 * before → after to show, not whether the adjustment is allowed.
 */
function parseAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  return amount === 0 ? null : amount;
}

/**
 * The amount awaiting confirmation, plus the action state as it stood when the
 * dialog was opened. A new state object means the action answered, which closes
 * the dialog — no effect involved, and no stale result wedging the next
 * adjustment shut.
 */
type Review = { amount: number; stateBefore?: AdminFormState } | null;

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
  const formRef = useRef<HTMLFormElement>(null);
  const [review, setReview] = useState<Review>(null);
  const [amountError, setAmountError] = useState<string | null>(null);

  // The fields stay uncontrolled, as they were, so React clears them when the
  // action completes — a credit adjustment is not idempotent and the second
  // click must not be one repeat of the first.
  const startReview = () => {
    const form = formRef.current;
    if (!form || pending) return;
    const raw = new FormData(form).get("amount");
    const amount = parseAmount(typeof raw === "string" ? raw : "");
    if (amount === null) {
      setAmountError(
        "Enter a whole number — positive to add credits, negative to remove them.",
      );
      return;
    }
    setAmountError(null);
    setReview({ amount, stateBefore: state });
  };

  // Whichever answer arrives, the dialog's job is done and the result belongs in
  // the form where the rest of the feedback lives. Identity, not the message: two
  // identical adjustments must both close the dialog.
  const open = review !== null && review.stateBefore !== state;
  const delta = review?.amount ?? 0;
  const removing = delta < 0;

  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">
        Current balance:{" "}
        <span className="text-2xl font-semibold tabular-nums text-foreground">
          {balance}
        </span>{" "}
        credits
      </p>
      <form
        ref={formRef}
        action={formAction}
        className="space-y-4"
        noValidate
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          // The trigger is a `type="button"`, so Enter in a field would otherwise
          // do nothing at all. Held here rather than in onSubmit so that stopping
          // the submission never depends on how React orders the action.
          startReview();
        }}
      >
        <input type="hidden" name="userId" value={userId} />
        <div className="space-y-1.5">
          <Label htmlFor="credit-amount">Amount</Label>
          <Input
            id="credit-amount"
            name="amount"
            type="number"
            step="1"
            required
            aria-invalid={amountError ? true : undefined}
            aria-describedby={amountError ? "credit-amount-error" : undefined}
            onChange={() => setAmountError(null)}
            placeholder="e.g. 25 or -10"
          />
          {amountError && (
            <p id="credit-amount-error" className="text-xs text-destructive">
              {amountError}
            </p>
          )}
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
        <Button type="button" className="w-full" disabled={pending} onClick={startReview}>
          {pending ? "Applying…" : "Review adjustment"}
        </Button>
      </form>

      <ConfirmDialog
        open={open}
        onOpenChange={(next) => setReview(next ? review : null)}
        title={
          removing
            ? `Remove ${Math.abs(delta)} credits?`
            : `Add ${delta} credits?`
        }
        description={
          removing
            ? "Takes credits back off this balance. It is written to the credit history against your name, and cannot be undone from here."
            : "Adds to this balance. It is written to the credit history against your name."
        }
        preview={
          <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">
            <span className="tabular-nums text-muted-foreground">{balance}</span>
            <span aria-hidden="true" className="px-1.5 text-muted-foreground">
              →
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {balance + delta}
            </span>{" "}
            <span className="text-muted-foreground">credits</span>
          </p>
        }
        confirmLabel={
          removing ? `Remove ${Math.abs(delta)} credits` : `Add ${delta} credits`
        }
        pendingLabel="Applying…"
        pending={pending}
        destructive={removing}
        // Only taking credits away gets the pause. Awarding credits is the
        // common case, and making that type a number is how a confirmation step
        // gets reflexively dismissed.
        typeToConfirm={removing ? String(delta) : undefined}
        // `adjustCreditsAction` is not idempotent — its own comment in `admin.ts`
        // warns that a retry double-applies it — so confirming re-submits this
        // form rather than calling the action from a second handler.
        onConfirm={() => formRef.current?.requestSubmit()}
      />
    </div>
  );
}