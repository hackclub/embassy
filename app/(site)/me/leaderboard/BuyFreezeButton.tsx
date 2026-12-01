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
import { slickPillClass } from "../cardFinish";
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

  const stampsLabel = (
    <span className="tabular-nums text-govuk-text-muted">
      {balance} {balance === 1 ? "stamp" : "stamps"}
    </span>
  );

  if (hasFreeze) {
    return (
      <p
        className={`${slickPillClass} inline-flex shrink-0 items-center gap-2 py-1.5`}
      >
        <span>
          <span aria-hidden="true">❄️</span> Freeze active
        </span>
        <span
          aria-hidden="true"
          className="h-3 w-px bg-black/15 dark:bg-white/20"
        />
        {stampsLabel}
      </p>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-2">
      {stampsLabel}
      <Dialog>
        <DialogTrigger
          render={
            <button
              type="button"
              aria-label="Buy a streak freeze"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-govuk-black px-3 py-1.5 font-polysans text-xs font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:bg-[#ecebe8] dark:text-[#0b0c0c]"
            />
          }
        >
          <span aria-hidden="true">❄️</span> Buy freeze
        </DialogTrigger>
        <DialogContent className="rounded-2xl border-black/10 bg-white/95 font-polysans text-govuk-black dark:border-white/10 dark:bg-[#1c1c1f]/95 dark:text-white">
          <DialogHeader>
            <DialogTitle className="font-pixel-hackers text-2xl leading-tight text-govuk-black dark:text-white">
              Buy a streak freeze
            </DialogTitle>
            <DialogDescription className="font-polysans text-sm leading-relaxed text-govuk-text-muted">
              One freeze covers a missed day and keeps your streak alive. It
              costs {cost} stamps, and you have {balance}.
            </DialogDescription>
          </DialogHeader>
          <form action={action}>
            <DialogFooter className="gap-2">
              <DialogClose render={<Button variant="outline" type="button" />}>
                Cancel
              </DialogClose>
              <Button
                type="submit"
                disabled={pending || !affordable}
                className="rounded-lg bg-govuk-black font-polysans text-white hover:opacity-85 dark:bg-[#ecebe8] dark:text-[#0b0c0c]"
              >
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
    </div>
  );
}
