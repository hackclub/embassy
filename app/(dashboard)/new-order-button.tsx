"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import CreateOrderForm from "./dashboard/CreateOrderForm";
import { useToast } from "@/components/console/toaster";

export default function NewOrderButton({
  yswses,
}: {
  yswses: { orgId: string; yswsId: string; label: string }[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const { toast } = useToast();

  const requested = searchParams.get("ysws");
  const active = useMemo(
    () => yswses.find((y) => y.yswsId === requested) ?? yswses[0],
    [yswses, requested],
  );

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "n" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active]);

  if (!active) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" onClick={() => setOpen(true)}>
        <PlusIcon />
        New order
        <kbd className="pointer-events-none hidden h-5 select-none items-center gap-1 rounded border border-white/20 bg-black/20 px-1.5 font-mono text-[10px] font-medium opacity-100 sm:inline-flex">
          ⌘N
        </kbd>
      </Button>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create passport order</DialogTitle>
          <DialogDescription>
            One order per participant, for {active.label}.
          </DialogDescription>
        </DialogHeader>
        <CreateOrderForm
          key={active.yswsId}
          orgId={active.orgId}
          yswsId={active.yswsId}
          onCreated={() => {
            /* The form's success branch used to be unreachable: this callback
               closed the dialog, so the {state?.ok && <FormAlerts .../>} it
               was meant to paint never rendered. The organiser's only feedback
               that the order existed was that the dialog disappeared. Toast
               first, then close, so the confirmation outlives the dialog. */
            toast({
              title: "Order created",
              description: `Passport order created for ${active.label}.`,
            });
            setOpen(false);
            router.refresh();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
