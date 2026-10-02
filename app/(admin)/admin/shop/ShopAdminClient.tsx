"use client";

import { useActionState } from "react";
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
import StatusBadge from "@/components/console/status-badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type ItemRow = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
  category: string | null;
  stock: number | null;
  maxPerUser: number;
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
            <PackageCheckIcon />
            Fulfillment queue
            {pendingOrders > 0 && (
              <span className="ml-1 rounded-md bg-white/20 px-1.5 py-0.5 text-xs tabular-nums">
                {pendingOrders}
              </span>
            )}
          </Button>
        }
      />

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Items</h2>
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No items yet — add the first one below.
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

function ItemEditor({ item, canDelete }: { item: ItemRow; canDelete: boolean }) {
  const [state, action, pending] = useActionState<
    ShopAdminFormState,
    FormData
  >(upsertShopItemAction, undefined);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {item.name}
          {item.isActive ? (
            <StatusBadge variant="active" />
          ) : (
            <StatusBadge variant="inactive" label="Hidden" />
          )}
        </CardTitle>
        <CardDescription>
          {item.price} credits · {item.category ?? "uncategorized"} ·{" "}
          {item.stock === null || item.stock < 0
            ? "unlimited stock"
            : `${item.stock} in stock`}
        </CardDescription>
        <CardAction className="flex items-center gap-1">
          <form action={toggleShopItemActiveAction}>
            <input type="hidden" name="itemId" value={item.id} />
            <Button type="submit" size="sm" variant="ghost">
              {item.isActive ? "Hide" : "Show"}
            </Button>
          </form>
          {canDelete && (
            <form action={deleteShopItemAction}>
              <input type="hidden" name="itemId" value={item.id} />
              <Button type="submit" size="sm" variant="destructive">
                <TrashIcon />
                Delete
              </Button>
            </form>
          )}
        </CardAction>
      </CardHeader>
      <CardContent>
        <form action={action} noValidate>
          <input type="hidden" name="itemId" value={item.id} />
          <ItemFields item={item} idPrefix={`item-${item.id}`} />
          {(state?.error || state?.ok) && (
            <div className="mt-3">
              <FormAlerts error={state?.error} ok={state?.ok} />
            </div>
          )}
          <Button type="submit" size="sm" className="mt-3" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function NewItemForm() {
  const [state, action, pending] = useActionState<
    ShopAdminFormState,
    FormData
  >(upsertShopItemAction, undefined);

  return (
    <Card className="border-dashed">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PlusIcon className="size-4" />
          Add an item
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} noValidate>
          <ItemFields idPrefix="new-item" />
          {(state?.error || state?.ok) && (
            <div className="mt-3">
              <FormAlerts error={state?.error} ok={state?.ok} />
            </div>
          )}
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
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Name</Label>
        <Input
          id={`${idPrefix}-name`}
          name="name"
          required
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
          placeholder="swag, tech, passport…"
          defaultValue={item?.category ?? ""}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-stock`}>Stock</Label>
        <Input
          id={`${idPrefix}-stock`}
          name="stock"
          type="number"
          min="-1"
          step="1"
          defaultValue={item?.stock ?? ""}
          placeholder="-1 = unlimited"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-maxPerUser`}>Max per user</Label>
        <Input
          id={`${idPrefix}-maxPerUser`}
          name="maxPerUser"
          type="number"
          min="-1"
          step="1"
          defaultValue={item?.maxPerUser ?? -1}
          placeholder="-1 = unlimited"
        />
      </div>
      <div className="sm:col-span-2 lg:col-span-3">
        <ConsoleImageUpload
          name="imageUrl"
          prefix="shop"
          label="Image"
          defaultValue={item?.imageUrl ?? ""}
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
        <Label htmlFor={`${idPrefix}-description`}>Description</Label>
        <Input
          id={`${idPrefix}-description`}
          name="description"
          defaultValue={item?.description ?? ""}
        />
      </div>
      <label
        htmlFor={`${idPrefix}-isActive`}
        className="flex items-center gap-2 text-sm font-medium"
      >
        <input
          id={`${idPrefix}-isActive`}
          type="checkbox"
          name="isActive"
          defaultChecked={item?.isActive ?? true}
          className="size-4 accent-[var(--primary)]"
        />
        Active (visible in the shop)
      </label>
    </div>
  );
}
