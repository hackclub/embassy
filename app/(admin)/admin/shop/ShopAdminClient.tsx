"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PackageCheckIcon, PinIcon, PinOffIcon, PlusIcon, TrashIcon } from "lucide-react";
import {
  upsertShopItemAction,
  toggleShopItemActiveAction,
  toggleShopItemPinnedAction,
  deleteShopItemAction,
} from "@/app/actions/shop";
import type { ShopAdminFormState } from "@/app/actions/shop";
import PageHeader from "@/components/console/page-header";
import FormAlerts from "@/components/console/form-alerts";
import { ConfirmDialog, useConfirmGate } from "@/components/console/confirm-action";
import { StatusPill } from "@/components/console/status-pill";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import ItemFields from "./ItemFields";

const OK_LIFETIME_MS = 8000;

export type ItemRow = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
  category: string | null;
  stock: number | null;
  maxPerUser: number;
  grantAmountCents: number | null;
  isActive: boolean;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
};

export default function ShopAdminClient({
  items,
  pendingOrders,
  isSuperadmin: canDeleteItems = false,
}: {
  items: ItemRow[];
  pendingOrders: number;
  isSuperadmin?: boolean;
}) {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Shop"
        description={`${items.length} item${items.length === 1 ? "" : "s"} in the catalogue.`}
        actions={
          <Button render={<Link href="/admin/shop/fulfillment" />}>
            <PackageCheckIcon aria-hidden="true" />
            Fulfillment queue
            {pendingOrders > 0 && <> ({pendingOrders} pending)</>}
          </Button>
        }
      />

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Items</h2>
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No items yet. Add the first one below.
          </p>
        )}
        {items.map((item) => (
          <ItemEditor key={item.id} item={item} canDelete={canDeleteItems} />
        ))}
        <NewItemForm />
      </section>
    </div>
  );
}

function Feedback({
  state,
  className,
}: {
  state: ShopAdminFormState;
  className: string;
}) {
  const [expired, setExpired] = useState<ShopAdminFormState>(undefined);
  const ok = state?.ok && expired !== state ? state.ok : undefined;

  useEffect(() => {
    if (!ok) return;
    const timer = setTimeout(() => setExpired(state), OK_LIFETIME_MS);
    return () => clearTimeout(timer);
  }, [ok, state]);

  const error = state?.error;
  const gap = error || ok ? className : "";

  return (
    <>
      <div role="status" className={gap}>
        {ok && (
          <p className="text-sm font-medium text-status-success-fg">{ok}</p>
        )}
      </div>
      {error && <FormAlerts error={error} />}
    </>
  );
}

function ItemEditor({ item, canDelete }: { item: ItemRow; canDelete: boolean }) {
  const [state, action, pending] = useActionState<
    ShopAdminFormState,
    FormData
  >(upsertShopItemAction, undefined);
  const [toggleState, toggleAction, toggling] = useActionState<
    ShopAdminFormState,
    FormData
  >(toggleShopItemActiveAction, undefined);
  const [pinState, pinAction, pinning] = useActionState<
    ShopAdminFormState,
    FormData
  >(toggleShopItemPinnedAction, undefined);
  const deleteFormRef = useRef<HTMLFormElement>(null);
  const [deleteState, deleteAction, deleting] = useActionState<
    ShopAdminFormState,
    FormData
  >(deleteShopItemAction, undefined);
  const confirm = useConfirmGate(deleteState);

  const stockSummary =
    item.stock === null || item.stock < 0
      ? "unlimited stock"
      : `${item.stock} in stock`;
  const perUserSummary =
    item.maxPerUser < 0 ? "no per-user limit" : `${item.maxPerUser} per user`;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <h3>{item.name}</h3>
          <StatusPill tone={item.isActive ? "success" : "neutral"}>
            {item.isActive ? "Active" : "Hidden"}
          </StatusPill>
          {item.isPinned && <StatusPill tone="info">Pinned</StatusPill>}
        </CardTitle>
        <CardDescription>
          {item.price} credits · {item.category ?? "uncategorized"} ·{" "}
          {stockSummary} · {perUserSummary}
          {item.grantAmountCents != null && (
            <> · grant ${item.grantAmountCents / 100}</>
          )}
        </CardDescription>
        <CardAction className="flex items-center gap-1">
          <form action={pinAction}>
            <input type="hidden" name="itemId" value={item.id} />
            <Button type="submit" size="sm" variant="ghost" disabled={pinning}>
              {item.isPinned ? (
                <PinOffIcon aria-hidden="true" />
              ) : (
                <PinIcon aria-hidden="true" />
              )}
              {pinning
                ? item.isPinned
                  ? "Unpinning…"
                  : "Pinning…"
                : item.isPinned
                  ? "Unpin"
                  : "Pin"}
            </Button>
          </form>
          <form action={toggleAction}>
            <input type="hidden" name="itemId" value={item.id} />
            <Button type="submit" size="sm" variant="ghost" disabled={toggling}>
              {toggling
                ? item.isActive
                  ? "Hiding…"
                  : "Showing…"
                : item.isActive
                  ? "Hide"
                  : "Show"}
            </Button>
          </form>
          {canDelete && (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={deleting}
              onClick={confirm.request}
            >
              <TrashIcon aria-hidden="true" />
              Delete
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent>
        <Feedback state={pinState} className="mb-3" />
        <Feedback state={toggleState} className="mb-3" />
        <form action={action}>
          <input type="hidden" name="itemId" value={item.id} />
          <Feedback state={state} className="mb-3" />
          <ItemFields item={item} idPrefix={`item-${item.id}`} />
          <Button type="submit" size="sm" className="mt-3" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </form>
        {canDelete && (
          <>
            <form ref={deleteFormRef} action={deleteAction} className="hidden">
              <input type="hidden" name="itemId" value={item.id} />
            </form>
            <Feedback state={deleteState} className="mt-3" />
            <ConfirmDialog
              open={confirm.open}
              onOpenChange={(next) => (next ? confirm.request() : confirm.dismiss())}
              title={`Delete ${item.name}?`}
              description={
                item.isActive
                  ? "The item disappears from the shop for everyone. This can't be undone."
                  : "This item is already hidden from the shop. Deleting it still can't be undone."
              }
              confirmLabel="Delete item"
              pendingLabel="Deleting…"
              pending={deleting}
              destructive
              typeToConfirm={item.name}
              onConfirm={() => deleteFormRef.current?.requestSubmit()}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function NewItemForm() {
  const [state, action, pending] = useActionState<
    ShopAdminFormState,
    FormData
  >(upsertShopItemAction, undefined);
  const [settled, setSettled] = useState(state);
  const [createKey, setCreateKey] = useState(0);
  if (state !== settled) {
    setSettled(state);
    if (state?.ok) setCreateKey((key) => key + 1);
  }

  return (
    <Card className="border-govuk-border border-dashed">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PlusIcon className="size-4" aria-hidden="true" />
          <h3>Add an item</h3>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Feedback state={state} className="mb-3" />
        <form key={createKey} action={action}>
          <ItemFields idPrefix="new-item" />
          <Button type="submit" size="sm" className="mt-3" disabled={pending}>
            {pending ? "Creating…" : "Create item"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
