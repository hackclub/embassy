"use client";

import { useState, useTransition } from "react";
import { PackageCheckIcon, XIcon } from "lucide-react";
import {
  fulfillShopOrdersAction,
  refundShopOrdersAction,
  reopenShopOrdersAction,
} from "@/app/actions/fulfillment";
import { useToast } from "@/components/console/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RefundDialog } from "./row-actions";

/**
 * Sticky bulk bar. Only appears while something is selected, and always shows
 * the count and the credits a refund would return — a bulk destructive action
 * has to state its blast radius.
 */
export default function BulkBar({
  selectedIds,
  credits,
  prizeCount,
  onClear,
  onReopen,
}: {
  selectedIds: string[];
  /** Credits the refund would return — shown in the confirmation. */
  credits: number;
  /** Physical units the selection represents. */
  prizeCount: number;
  onClear: () => void;
  onReopen: (ids: string[]) => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");
  const [refundOpen, setRefundOpen] = useState(false);

  // Hooks must run on every render, so the early return can't come first.
  const deliver = () => {
    const body = new FormData();
    for (const id of selectedIds) body.append("orderId", id);
    if (note.trim()) body.append("fulfillmentNote", note.trim());
    startTransition(async () => {
      const result = await fulfillShopOrdersAction(undefined, body);
      if (result?.error) {
        toast({
          title: "Couldn't mark delivered.",
          description: result.error,
          tone: "danger",
        });
        return;
      }
      const affected = result?.affectedIds ?? [];
      toast({
        title: result?.ok ?? "Delivered.",
        undoLabel: "Undo",
        onUndo: () => onReopen(affected),
      });
      setNote("");
    });
  };

  const undoReopen = (ids: string[]) => {
    const body = new FormData();
    for (const id of ids) body.append("orderId", id);
    startTransition(async () => {
      const result = await reopenShopOrdersAction(undefined, body);
      if (result?.error) {
        toast({
          title: "Couldn't undo.",
          description: result.error,
          tone: "danger",
        });
        return;
      }
      toast({ title: result?.ok ?? "Reopened." });
    });
  };

  const refund = () => {
    const body = new FormData();
    for (const id of selectedIds) body.append("orderId", id);
    startTransition(async () => {
      const result = await refundShopOrdersAction(undefined, body);
      setRefundOpen(false);
      if (result?.error) {
        toast({
          title: "Refund failed.",
          description: result.error,
          tone: "danger",
        });
        return;
      }
      toast({ title: result?.ok ?? "Refunded." });
      onClear();
    });
  };

  if (selectedIds.length === 0) return null;

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-popover/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-popover/80"
      // Announced so a screen reader hears the selection change that put this
      // bar on screen.
      role="region"
      aria-label="Bulk actions"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
        <p className="text-sm font-medium" role="status" aria-live="polite">
          {selectedIds.length} selected · {prizeCount} prize
          {prizeCount === 1 ? "" : "s"} to post
        </p>

        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Label
            htmlFor="bulk-fulfillment-note"
            className="text-xs text-muted-foreground"
          >
            Note
          </Label>
          <Input
            id="bulk-fulfillment-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="Grant link or tracking URL"
            className="h-8 min-w-40 max-w-64"
          />
          <Button size="sm" onClick={deliver} disabled={pending}>
            <PackageCheckIcon />
            {pending ? "Working…" : "Mark delivered"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => setRefundOpen(true)}
          >
            Refund
          </Button>
        </div>

        <Button size="sm" variant="ghost" onClick={onClear} disabled={pending}>
          <XIcon />
          Clear selection
        </Button>
      </div>

      <RefundDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        pending={pending}
        onConfirm={refund}
        count={selectedIds.length}
        credits={credits}
        description={`${selectedIds.length} selected order${selectedIds.length === 1 ? "" : "s"}`}
      />
    </div>
  );
}

export { BulkBar };
