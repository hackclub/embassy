"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  CheckCircle2Icon,
  CircleIcon,
  MailIcon,
  MapPinIcon,
  PhoneIcon,
  PackageCheckIcon,
  UndoIcon,
  XCircleIcon,
} from "lucide-react";
import {
  fulfillShopOrdersAction,
  refundShopOrdersAction,
  reopenShopOrderAction,
} from "@/app/actions/fulfillment";
import { useToast } from "@/components/console/toaster";
import { MetaTag, StatusPill } from "@/components/console/status-pill";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import CopyButton from "./copy-button";
import FinishActions from "./finish-actions";
import FulfillmentNoteField from "./fulfillment-note-field";
import OrderCostInfo from "./order-cost-info";
import {
  addressLines,
  displayName,
  formatDateTime,
  relativeAge,
  type QueueOrder,
} from "./order-utils";
import { RefundDialog } from "./row-actions";
import { preferredName } from "@/lib/user-name";

export default function OrderDrawer({
  order,
  open,
  onOpenChange,
  isSuperadmin,
}: {
  order: QueueOrder | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isSuperadmin: boolean;
}) {
  if (!order) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto sm:max-w-md"
      >
        <SheetHeader>
          <SheetTitle>{order.item.name}</SheetTitle>
          <SheetDescription>
            {displayName(order.user)} · ordered {formatDateTime(order.createdAt)}
          </SheetDescription>
        </SheetHeader>

        <DrawerBody order={order} isSuperadmin={isSuperadmin} />
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({
  order,
  isSuperadmin,
}: {
  order: QueueOrder;
  isSuperadmin: boolean;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState(order.fulfillmentNote ?? "");
  const [refundOpen, setRefundOpen] = useState(false);

  const deliver = () => {
    const body = new FormData();
    body.append("orderId", order.id);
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
      toast({
        title: "Order marked delivered.",
        description: `${order.item.name} · ${displayName(order.user)}`,
        undoLabel: "Undo",
        onUndo: () => void undo(order.id),
      });
    });
  };

  const undo = async (orderId: string) => {
    const body = new FormData();
    body.append("orderId", orderId);
    const result = await reopenShopOrderAction(undefined, body);
    if (result?.error) {
      toast({ title: "Couldn't reopen.", description: result.error, tone: "danger" });
    }
  };

  const reopen = () => {
    startTransition(async () => {
      const result = await reopenShopOrderAction(undefined, buildReopenBody(order.id));
      if (result?.error) {
        toast({
          title: "Couldn't reopen.",
          description: result.error,
          tone: "danger",
        });
        return;
      }
      toast({
        title: "Order reopened.",
        description: `${order.item.name} is back in the queue.`,
      });
    });
  };

  const refund = () => {
    startTransition(async () => {
      const result = await refundShopOrdersAction(undefined, buildRefundBody(order.id));
      setRefundOpen(false);
      if (result?.error) {
        toast({
          title: "Refund failed.",
          description: result.error,
          tone: "danger",
        });
        return;
      }
      toast({
        title: "Order cancelled and refunded.",
        description: `${order.creditsSpent} credits returned to the buyer.`,
      });
    });
  };

  const address = addressLines(order.user);
  const buyer = displayName(order.user);

  return (
    <div className="flex flex-col gap-6 px-4 pb-4">
      <section className="space-y-2">
        <SectionLabel>Order</SectionLabel>
        <div className="flex items-center gap-1.5">
          <code className="rounded-sm border border-status-neutral-border bg-status-neutral-bg px-1.5 py-0.5 font-mono text-xs">
            {order.id}
          </code>
          <CopyButton value={order.id} label="order ID" />
        </div>
        <div className="flex items-center gap-2">
          <StatusPill
            tone={
              order.status === "PENDING"
                ? "warning"
                : order.status === "FULFILLED"
                  ? "success"
                  : "neutral"
            }
          >
            {order.status === "PENDING"
              ? "Pending"
              : order.status === "FULFILLED"
                ? "Delivered"
                : "Cancelled"}
          </StatusPill>
          <span className="text-xs text-muted-foreground">
            waiting {relativeAge(order.createdAt)}
          </span>
        </div>
      </section>

      <section className="space-y-2">
        <SectionLabel>Buyer</SectionLabel>
        <p className="text-sm font-medium">{buyer}</p>
        {order.user?.email && (
          <div className="flex items-center gap-1.5">
            <MailIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <a
              href={`mailto:${order.user.email}`}
              className="truncate text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {order.user.email}
            </a>
            <CopyButton value={order.user.email} label="email" />
          </div>
        )}
        {order.user && (
          <Button
            variant="outline"
            size="sm"
            className="mt-1"
            render={<Link href={`/admin/users/${order.user.id}`} />}
          >
            View user
          </Button>
        )}
      </section>

      <section className="space-y-2">
        <SectionLabel>Address</SectionLabel>
        <div className="flex items-start gap-1.5">
          <MapPinIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          {address.length > 0 ? (
            <>
              <address className="flex-1 text-sm not-italic text-muted-foreground">
                {address.map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </address>
              <CopyButton value={address.join("\n")} label="address" />
            </>
          ) : (
            <p className="flex-1 text-sm text-muted-foreground">
              {isSuperadmin
                ? "No address on file. Confirm delivery details with the buyer."
                : "Withheld. A buyer's home address is only visible to superadmins. Ask a superadmin to confirm delivery details."}
            </p>
          )}
        </div>
        {isSuperadmin && (
          <p className="text-xs leading-relaxed text-status-warning-fg">
            HCA-verified address from the buyer&apos;s profile, not a confirmed
            shipping address for this prize.
          </p>
        )}
        {isSuperadmin && (
          <div className="flex items-start gap-1.5">
            <PhoneIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            {order.user?.phoneNumber ? (
              <>
                <p className="flex-1 text-sm text-muted-foreground">{order.user.phoneNumber}</p>
                <CopyButton value={order.user.phoneNumber} label="phone number" />
              </>
            ) : (
              <p className="flex-1 text-sm text-muted-foreground">No phone number on file.</p>
            )}
          </div>
        )}
      </section>

      <OrderCostInfo order={order} />

      <section className="space-y-2">
        <SectionLabel>Prize</SectionLabel>
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{order.item.name}</span>
          <MetaTag>× {order.quantity}</MetaTag>
          {order.item.category && <MetaTag>{order.item.category}</MetaTag>}
        </div>
        <p className="text-sm text-muted-foreground tabular-nums">
          {order.creditsSpent} credit{order.creditsSpent === 1 ? "" : "s"}
        </p>
        {order.note && (
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Buyer note:</span>{" "}
            {order.note}
          </p>
        )}
      </section>

      <section className="space-y-3">
        <SectionLabel>Status</SectionLabel>
        <ol className="space-y-3">
          <TimelineStep
            icon={<CircleIcon className="size-3.5" aria-hidden="true" />}
            label="Ordered"
            at={order.createdAt}
            done
          />
          {order.status === "FULFILLED" ? (
            <>
              <TimelineStep
                icon={<CheckCircle2Icon className="size-3.5" aria-hidden="true" />}
                label="Delivered"
                at={order.fulfilledAt}
                detail={
                  order.fulfilledBy ? `by ${preferredName(order.fulfilledBy)}` : null
                }
                done
              />
              {order.fulfillmentNote && (
                <li className="flex flex-col gap-1 pl-6">
                  <Label className="text-xs text-muted-foreground">Note</Label>
                  <div className="flex items-start gap-1.5">
                    <code className="flex-1 rounded-sm border border-status-neutral-border bg-status-neutral-bg px-1.5 py-1 font-mono text-xs break-all">
                      {order.fulfillmentNote}
                    </code>
                    <CopyButton value={order.fulfillmentNote} label="note" />
                  </div>
                </li>
              )}
            </>
          ) : order.status === "CANCELLED" ? (
            <TimelineStep
              icon={<XCircleIcon className="size-3.5" aria-hidden="true" />}
              label="Cancelled & refunded"
              at={order.cancelledAt ?? null}
              detail={
                order.cancelledBy ? `by ${preferredName(order.cancelledBy)}` : null
              }
              done
              tone="danger"
            />
          ) : (
            <TimelineStep
              icon={<CircleIcon className="size-3.5" aria-hidden="true" />}
              label="Delivered"
              done={false}
            />
          )}
        </ol>
      </section>

      <SheetFooter className="border-t border-govuk-border pt-4">
        {order.status === "PENDING" && (
          <div className="flex flex-col gap-3">
            <FulfillmentNoteField
              id={`drawer-note-${order.id}`}
              value={note}
              onChange={setNote}
            />
            <FinishActions order={order} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={deliver} disabled={pending}>
                <PackageCheckIcon aria-hidden="true" />
                {pending ? "Saving…" : "Mark delivered"}
              </Button>
              {isSuperadmin && (
                <Button
                  variant="outline"
                  onClick={() => setRefundOpen(true)}
                  disabled={pending}
                >
                  Refund
                </Button>
              )}
            </div>
          </div>
        )}
        {order.status === "FULFILLED" && (
          <Button variant="outline" onClick={reopen} disabled={pending}>
            <UndoIcon aria-hidden="true" />
            {pending ? "Reopening…" : "Reopen order"}
          </Button>
        )}
        {order.status === "CANCELLED" && (
          <p className="text-sm text-muted-foreground">
            This order was cancelled and refunded. No further action.
          </p>
        )}
      </SheetFooter>

      <RefundDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        pending={pending}
        onConfirm={refund}
        count={1}
        credits={order.creditsSpent}
        description={`${order.item.name} × ${order.quantity} · ${buyer}`}
      />
    </div>
  );
}

function buildReopenBody(orderId: string) {
  const body = new FormData();
  body.append("orderId", orderId);
  return body;
}

function buildRefundBody(orderId: string) {
  const body = new FormData();
  body.append("orderId", orderId);
  return body;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
      {children}
    </p>
  );
}

function TimelineStep({
  icon,
  label,
  at,
  detail,
  done,
  tone = "success",
}: {
  icon: React.ReactNode;
  label: string;
  at?: string | null;
  detail?: string | null;
  done: boolean;
  tone?: "success" | "danger";
}) {
  return (
    <li className="flex gap-3">
      <span
        className={
          done
            ? tone === "danger"
              ? "mt-0.5 text-status-danger-dot"
              : "mt-0.5 text-status-success-dot"
            : "mt-0.5 text-muted-foreground/40"
        }
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className={done ? "text-sm font-medium" : "text-sm text-muted-foreground"}>
          {label}
        </p>
        {at && <p className="text-xs text-muted-foreground">{formatDateTime(at)}</p>}
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
    </li>
  );
}
