"use client";

import { useState, useTransition } from "react";
import { MoreHorizontalIcon, PackageCheckIcon, UndoIcon } from "lucide-react";
import {
  refundShopOrdersAction,
  reopenShopOrderAction,
} from "@/app/actions/fulfillment";
import { useToast } from "@/components/console/toaster";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FulfillmentNoteField } from "./fulfillment-note-field";
import type { QueueOrder } from "./order-utils";

/** Builds the hidden-id form body both the dialog and the drawer submit. */
export function orderIdFields(orderId: string) {
  return <input type="hidden" name="orderId" value={orderId} />;
}

/**
 * Per-row actions. Pending rows act inline — the queue is a work list, and a
 * confirmation step on the happy path is friction. Refund is the exception:
 * it returns credits, so it always confirms and states the amount.
 */
export default function RowActions({
  order,
  isSuperadmin,
  onOpenDetail,
}: {
  order: QueueOrder;
  isSuperadmin: boolean;
  onOpenDetail?: (order: QueueOrder) => void;
}) {
  if (order.status === "CANCELLED") return null;
  if (order.status === "FULFILLED") {
    return <ReopenAction order={order} />;
  }
  return (
    <div className="flex items-center justify-end gap-1.5">
      <Button
        type="button"
        size="sm"
        onClick={(e) => {
          e.stopPropagation();
          onOpenDetail?.(order);
        }}
      >
        <PackageCheckIcon aria-hidden="true" />
        Mark delivered
      </Button>
      {isSuperadmin && (
        <RefundButton order={order} />
      )}
      {onOpenDetail && (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`More actions for ${order.item.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenDetail(order);
          }}
        >
          <MoreHorizontalIcon aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

// A delivered row's only action is reopen, so it needs no detail handler: the
// whole row is already the drawer trigger in `queue-table`.
function ReopenAction({ order }: { order: QueueOrder }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  const reopen = () => {
    const body = new FormData();
    body.append("orderId", order.id);
    startTransition(async () => {
      const result = await reopenShopOrderAction(undefined, body);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setError(null);
      toast({
        title: "Order reopened.",
        description: `${order.item.name} is back in the queue.`,
      });
    });
  };

  return (
    <div className="flex justify-end">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={(e) => {
          e.stopPropagation();
          reopen();
        }}
      >
        <UndoIcon aria-hidden="true" />
        {pending ? "Reopening…" : "Reopen"}
      </Button>
      {/* Mounted only while there is an error. A live region that is always in
          the DOM announces nothing useful and just costs a screen reader a node
          on every row of a 25-row page. */}
      {error && (
        <span role="alert" className="sr-only">
          {error}
        </span>
      )}
    </div>
  );
}

function RefundButton({ order }: { order: QueueOrder }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  const confirm = () => {
    const body = new FormData();
    body.append("orderId", order.id);
    startTransition(async () => {
      const result = await refundShopOrdersAction(undefined, body);
      setOpen(false);
      if (result?.error) {
        toast({ title: "Refund failed.", description: result.error, tone: "danger" });
        return;
      }
      toast({
        title: "Order cancelled and refunded.",
        description: `${order.creditsSpent} credit${order.creditsSpent === 1 ? "" : "s"} returned to ${order.user?.name ?? "the buyer"}.`,
      });
    });
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        Refund
      </Button>
      <RefundDialog
        open={open}
        onOpenChange={setOpen}
        pending={pending}
        onConfirm={confirm}
        count={1}
        credits={order.creditsSpent}
        description={`${order.item.name} × ${order.quantity} · ${order.user?.name ?? order.user?.email ?? "Unknown buyer"}`}
      />
    </>
  );
}

/**
 * Shared confirmation for single and bulk refunds. Always states the credits
 * going back, because that's the part an admin can't undo.
 */
export function RefundDialog({
  open,
  onOpenChange,
  pending,
  onConfirm,
  count,
  credits,
  description,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  onConfirm: () => void;
  count: number;
  credits: number;
  description: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {count === 1 ? "Refund this order?" : `Refund ${count} orders?`}
          </DialogTitle>
          <DialogDescription>
            {description}. This cancels{" "}
            {count === 1 ? "it" : "them"}, returns{" "}
            <strong className="text-foreground">
              {credits} credit{credits === 1 ? "" : "s"}
            </strong>{" "}
            to the buyer{count === 1 ? "" : "s"}, and puts the stock back. It
            can&apos;t be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending ? "Refunding…" : `Refund ${credits} credits`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export { FulfillmentNoteField };
export type { QueueOrder };
