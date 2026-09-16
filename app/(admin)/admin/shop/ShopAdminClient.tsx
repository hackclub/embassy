"use client";

import { useActionState } from "react";
import { PlusIcon, TrashIcon } from "lucide-react";
import {
  upsertShopItemAction,
  toggleShopItemActiveAction,
  deleteShopItemAction,
  fulfillShopOrderAction,
  cancelShopOrderAction,
} from "@/app/actions/shop";
import type { ShopAdminFormState } from "@/app/actions/shop";
import PageHeader from "@/components/console/page-header";
import FormAlerts from "@/components/console/form-alerts";
import StatusBadge from "@/components/console/status-badge";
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

type OrderRow = {
  id: string;
  quantity: number;
  creditsSpent: number;
  status: "PENDING" | "FULFILLED" | "CANCELLED";
  note: string | null;
  createdAt: string;
  updatedAt: string;
  user: { name: string | null; email: string | null } | null;
  item: { name: string; price: number };
};

const orderStatusVariant = {
  PENDING: "awaiting",
  FULFILLED: "delivered",
  CANCELLED: "cancelled",
} as const;

function datetimeLabel(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export default function ShopAdminClient({
  items,
  orders,
  isSuperadmin: canDeleteOrders = false,
}: {
  items: ItemRow[];
  orders: OrderRow[];
  isSuperadmin?: boolean;
}) {
  const pendingOrders = orders.filter((o) => o.status === "PENDING").length;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Shop"
        description={`${items.length} items · ${pendingOrders} pending order${
          pendingOrders === 1 ? "" : "s"
        }`}
      />

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Items</h2>
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No items yet — add the first one below.
          </p>
        )}
        {items.map((item) => (
          <ItemEditor key={item.id} item={item} canDelete={canDeleteOrders} />
        ))}
        <NewItemForm />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Orders</h2>
        {orders.length === 0 ? (
          <p className="text-sm text-muted-foreground">No shop orders yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-9">Item</TableHead>
                  <TableHead className="h-9">Buyer</TableHead>
                  <TableHead className="h-9">Credits</TableHead>
                  <TableHead className="h-9">Status</TableHead>
                  <TableHead className="h-9">When</TableHead>
                  <TableHead className="h-9 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell className="font-medium">
                      {order.item.name} × {order.quantity}
                    </TableCell>
                    <TableCell>
                      <span className="block max-w-48 truncate">
                        {order.user?.name ?? order.user?.email ?? "Unknown user"}
                      </span>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {order.creditsSpent}
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        variant={orderStatusVariant[order.status]}
                        label={
                          order.status.charAt(0) +
                          order.status.slice(1).toLowerCase()
                        }
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {datetimeLabel(order.createdAt)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-2">
                        <form action={fulfillShopOrderAction}>
                          <input type="hidden" name="orderId" value={order.id} />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={order.status !== "PENDING"}
                          >
                            Fulfill
                          </Button>
                        </form>
                        {canDeleteOrders && (
                          <form action={cancelShopOrderAction}>
                            <input type="hidden" name="orderId" value={order.id} />
                            <Button
                              type="submit"
                              size="sm"
                              variant="destructive"
                              disabled={order.status !== "PENDING"}
                            >
                              Cancel &amp; refund
                            </Button>
                          </form>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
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
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-imageUrl`}>Image URL</Label>
        <Input
          id={`${idPrefix}-imageUrl`}
          name="imageUrl"
          type="url"
          placeholder="https://…"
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
