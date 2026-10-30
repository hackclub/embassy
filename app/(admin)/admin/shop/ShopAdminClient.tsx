"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PackageCheckIcon, PlusIcon, TrashIcon } from "lucide-react";
import {
  upsertShopItemAction,
  toggleShopItemActiveAction,
  deleteShopItemAction,
} from "@/app/actions/shop";
import type { ShopAdminFormState } from "@/app/actions/shop";
import PageHeader from "@/components/console/page-header";
import FormAlerts from "@/components/console/form-alerts";
import { ConfirmDialog, useConfirmGate } from "@/components/console/confirm-action";
import { StatusPill } from "@/components/console/status-pill";
import ConsoleImageUpload from "@/components/console/image-upload";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const DESCRIPTION_LIMIT = 300;
const OK_LIFETIME_MS = 8000;

type ItemRow = {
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
        </CardTitle>
        <CardDescription>
          {item.price} credits · {item.category ?? "uncategorized"} ·{" "}
          {stockSummary} · {perUserSummary}
          {item.grantAmountCents != null && (
            <> · grant ${item.grantAmountCents / 100}</>
          )}
        </CardDescription>
        <CardAction className="flex items-center gap-1">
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

function ItemFields({
  item,
  idPrefix,
}: {
  item?: ItemRow;
  idPrefix: string;
}) {
  const [description, setDescription] = useState(item?.description ?? "");
  const descriptionHintId = `${idPrefix}-description-hint`;
  const descriptionCountId = `${idPrefix}-description-count`;
  const stockHintId = `${idPrefix}-stock-hint`;
  const maxPerUserHintId = `${idPrefix}-max-per-user-hint`;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Name</Label>
        <Input
          id={`${idPrefix}-name`}
          name="name"
          required
          maxLength={80}
          defaultValue={item?.name ?? ""}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-price`}>Price (credits)</Label>
        <Input
          id={`${idPrefix}-price`}
          name="price"
          type="number"
          min="0"
          step="1"
          required
          defaultValue={item?.price ?? ""}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-category`}>Category</Label>
        <Input
          id={`${idPrefix}-category`}
          name="category"
          maxLength={40}
          placeholder="swag, tech, passport…"
          defaultValue={item?.category ?? ""}
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
        <Label htmlFor={`${idPrefix}-description`}>Description</Label>
        <Textarea
          id={`${idPrefix}-description`}
          name="description"
          rows={3}
          maxLength={DESCRIPTION_LIMIT}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          aria-describedby={`${descriptionHintId} ${descriptionCountId}`}
        />
        <p
          id={descriptionHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Optional. Makers read this on the shop page, so write it as prose.
        </p>
        <p id={descriptionCountId} className="text-xs text-muted-foreground">
          {description.length} of {DESCRIPTION_LIMIT} characters
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-stock`}>Stock</Label>
        <Input
          id={`${idPrefix}-stock`}
          name="stock"
          type="number"
          min="-1"
          step="1"
          aria-describedby={stockHintId}
          defaultValue={item?.stock ?? ""}
        />
        <p
          id={stockHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Leave empty or use -1 for unlimited.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-maxPerUser`}>Max per user</Label>
        <Input
          id={`${idPrefix}-maxPerUser`}
          name="maxPerUser"
          type="number"
          min="-1"
          step="1"
          aria-describedby={maxPerUserHintId}
          defaultValue={item?.maxPerUser ?? -1}
        />
        <p
          id={maxPerUserHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Leave empty or use -1 for unlimited.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-grantAmount`}>Grant amount ($)</Label>
        <Input
          id={`${idPrefix}-grantAmount`}
          name="grantAmountDollars"
          type="number"
          min="1"
          step="1"
          placeholder="e.g. 50"
          defaultValue={
            item?.grantAmountCents != null
              ? String(item.grantAmountCents / 100)
              : ""
          }
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Optional. Whole dollars funded when this item is a grant. Converted
          to cents for the card grant CSV.
        </p>
      </div>
      <label
        htmlFor={`${idPrefix}-isActive`}
        className="flex items-center gap-2 self-end text-sm font-medium"
      >
        <input
          id={`${idPrefix}-isActive`}
          type="checkbox"
          name="isActive"
          defaultChecked={item?.isActive ?? true}
          className="size-4 accent-govuk-black"
        />
        Active (visible in the shop)
      </label>
      <div className="sm:col-span-2 lg:col-span-3">
        <ConsoleImageUpload
          name="imageUrl"
          prefix="shop"
          label="Image"
          defaultValue={item?.imageUrl ?? ""}
        />
      </div>
    </div>
  );
}
