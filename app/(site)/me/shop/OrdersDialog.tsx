"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { slickFocusClass, slickPanelClass } from "../cardFinish";

export default function OrdersDialog({
  startOpen,
  children,
}: {
  startOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        className={`${slickPanelClass} ${slickFocusClass} inline-flex min-h-11 cursor-pointer items-center rounded-xl px-4 text-sm font-medium hover:bg-black/[0.04] dark:hover:bg-white/10`}
      >
        Your orders
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-black/10 bg-white p-5 font-polysans text-govuk-black ring-0 sm:max-w-xl dark:border-white/10 dark:bg-[#1c1c1f] dark:text-white">
        <DialogHeader>
          <DialogTitle className="font-polysans text-xl font-medium text-govuk-black dark:text-white">
            Your orders
          </DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
