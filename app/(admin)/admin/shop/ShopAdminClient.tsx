"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PackageCheckIcon, PinIcon, PinOffIcon, TrashIcon } from "lucide-react";
import {
  upsertShopItemAction,
  toggleShopItemActiveAction,
  toggleShopItemPinnedAction,
  deleteShopItemAction,
} from "@/app/actions/shop";
import type { ShopAdminFormState } from "@/app/actions/shop";
import PageHeader from "@/components/console/page-header";
import FormAlerts from "@/components/console/form-alerts";
import {
  ConfirmDialog,
  useConfirmGate,
} from "@/components/console/confirm-action";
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
import ItemBadges from "./ItemBadges";
import ItemFields from "./ItemFields";
import { validateItemForm } from "./itemValidation";
import type { ItemFieldErrors } from "./itemValidation";
import NewItemDialog from "./NewItemDialog";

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
  costCents: number | null;
  sourcingUrl: string | null;
  sourcingNotes: string | null;
  separateQueue: boolean;
  isActive: boolean;
  isPinned: boolean;
  regionalPrices: {
    region: string;
    price: number | null;
    hidden: boolean;
    costCents: number | null;
  }[];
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
  const [onlyMissingCost, setOnlyMissingCost] = useState(false);
  const visibleItems = onlyMissingCost
    ? items.filter((item) => item.costCents === null)
    : items;
  const categories = [
    ...new Set(
      items
        .map((item) => item.category)
        .filter((value): value is string => !!value),
    ),
  ].sort();

  return (
    <div className="space-y-8">
      <PageHeader
        title="Shop"
        description={`${items.length} item${items.length === 1 ? "" : "s"} in the catalogue.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <NewItemDialog categories={categories} />
            <Button
              variant="outline"
              render={<Link href="/admin/shop/fulfillment" />}
            >
              <PackageCheckIcon aria-hidden="true" />
              Fulfillment queue
              {pendingOrders > 0 && <> ({pendingOrders} pending)</>}
            </Button>
          </div>
        }
      />

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Items</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={onlyMissingCost}
              onChange={(event) => setOnlyMissingCost(event.target.checked)}
              className="size-4 accent-govuk-black"
            />
            Only items with no cost set (
            {items.filter((item) => item.costCents === null).length})
          </label>
        </div>
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No items yet. Use New item at the top to add the first one.
          </p>
        )}
        {visibleItems.map((item) => (
          <ItemEditor
            key={item.id}
            item={item}
            canDelete={canDeleteItems}
            categories={categories}
          />
        ))}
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

function ItemEditor({
  item,
  canDelete,
  categories,
}: {
  item: ItemRow;
  canDelete: boolean;
  categories: string[];
}) {
  const [fieldErrors, setFieldErrors] = useState<ItemFieldErrors>({});
  const [state, action, pending] = useActionState<ShopAdminFormState, FormData>(
    upsertShopItemAction,
    undefined,
  );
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
          <ItemBadges item={item} />
        </CardTitle>
        <CardDescription>
          {item.price} stamps
          {item.regionalPrices.length > 0 && (
            <> ({item.regionalPrices.length} regional)</>
          )}{" "}
          · {item.category ?? "uncategorized"} ·{" "}
          {stockSummary} · {perUserSummary}
          {item.grantAmountCents != null && (
            <> · grant ${item.grantAmountCents / 100}</>
          )}
          {item.costCents !== null && <> · cost ${(item.costCents / 100).toFixed(2)}</>}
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
        <form
          action={action}
          noValidate
          onSubmit={(event) => {
            const errors = validateItemForm(new FormData(event.currentTarget));
            setFieldErrors(errors);
            if (Object.keys(errors).length > 0) event.preventDefault();
          }}
        >
          <input type="hidden" name="itemId" value={item.id} />
          <Feedback state={state} className="mb-3" />
          <ItemFields
            item={item}
            idPrefix={`item-${item.id}`}
            categories={categories}
            errors={fieldErrors}
          />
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
              onOpenChange={(next) =>
                next ? confirm.request() : confirm.dismiss()
              }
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
