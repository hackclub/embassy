"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  buyStreakFreezeAction,
  type FreezeFormState,
} from "@/app/actions/streak-freeze";

export default function BuyFreezeButton({
  cost,
  hasFreeze,
  balance,
}: {
  cost: number;
  hasFreeze: boolean;
  balance: number;
}) {
  const [state, action, pending] = useActionState<FreezeFormState, FormData>(
    buyStreakFreezeAction,
    {},
  );
  const affordable = balance >= cost;

  const balanceLine = (
    <span className="font-inconsolata text-[11px] tabular-nums text-govuk-text-muted">
      {balance} {balance === 1 ? "stamp" : "stamps"}
    </span>
  );

  if (hasFreeze) {
    return (
      <div className="flex shrink-0 flex-col items-end gap-1">
        <p className="inline-flex items-center gap-1.5 rounded-sm bg-govuk-blue/[0.08] px-3 py-1 font-inconsolata text-[11px] font-bold uppercase tracking-[0.08em] text-govuk-blue">
          <span aria-hidden="true">❄️</span> Freeze active
        </p>
        {balanceLine}
      </div>
    );
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <Dialog>
        <DialogTrigger
          render={
            <button
              type="button"
              aria-label="Buy a streak freeze"
              className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-govuk-grey-1/60 px-3 py-1 font-inconsolata text-sm font-bold text-govuk-black backdrop-blur-md transition-colors hover:bg-govuk-grey-1"
            />
          }
        >
          <span aria-hidden="true">❄️+</span>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buy a streak freeze</DialogTitle>
            <DialogDescription>
              One freeze covers a missed day and keeps your streak alive. It
              costs {cost} stamps, and you have {balance}.
            </DialogDescription>
          </DialogHeader>
          <form action={action}>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" type="button" />}>
                Cancel
              </DialogClose>
              <Button type="submit" disabled={pending || !affordable}>
                {pending
                  ? "Buying…"
                  : affordable
                    ? `Buy for ${cost} stamps`
                    : "Not enough stamps"}
              </Button>
            </DialogFooter>
            {state.error && (
              <p role="alert" className="mt-2 text-[11px] text-govuk-red">
                {state.error}
              </p>
            )}
          </form>
        </DialogContent>
      </Dialog>
      {balanceLine}
    </div>
  );
}
