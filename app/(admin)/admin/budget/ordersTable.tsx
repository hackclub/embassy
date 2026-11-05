"use client";

import { useMemo, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/console/toaster";
import { formatCents } from "@/lib/budget";
import { setOrderExcludedAction } from "@/app/actions/budget";
import RemoveDialog from "./removeDialog";

type OrderRow = {
  id: string;
  status: "PENDING" | "FULFILLED" | "CANCELLED";
  itemName: string;
  who: string;
  quantity: number;
  valueCents: number;
  stampsSpent: number;
  listPrice: number;
  overpaid: boolean;
  occurredOn: string;
  excluded: boolean;
  excludeReason: string | null;
};

type View = "counted" | "overpaid" | "removed";
const pageSize = 25;

export default function OrdersTable({ orders }: { orders: OrderRow[] }) {
  const { toast } = useToast();
  const [view, setView] = useState<View>("counted");
  const [limit, setLimit] = useState(pageSize);
  const [removing, setRemoving] = useState<OrderRow | null>(null);
  const [pending, startTransition] = useTransition();

  const visible = useMemo(
    () =>
      orders.filter((order) =>
        view === "removed" ? order.excluded : !order.excluded && (view === "counted" || order.overpaid),
      ),
    [orders, view],
  );
  const counted = orders.filter((order) => !order.excluded);
  const fulfilledCents = counted.filter((order) => order.status === "FULFILLED").reduce((sum, order) => sum + order.valueCents, 0);
  const pendingCents = counted.filter((order) => order.status === "PENDING").reduce((sum, order) => sum + order.valueCents, 0);

  const toggle = (order: OrderRow, excluded: boolean, reason?: string) =>
    startTransition(async () => {
      const result = await setOrderExcludedAction(order.id, excluded, reason);
      if (result.error) toast({ title: "Could not update", description: result.error, tone: "danger" });
      else toast({ title: result.ok ?? "Done" });
      setRemoving(null);
    });

  return (
    <Card>
      <CardHeader className="gap-4">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <CardTitle className="font-departure text-base text-amber-500">fulfillment from the shop</CardTitle>
            <CardDescription>
              Orders from the fulfillment queue, valued at $4.50 per hour of credits (card grants at their grant amount). Remove test
              orders so they stop counting.
            </CardDescription>
          </div>
          <div className="flex gap-6 font-departure text-sm tabular-nums">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">fulfilled</p>
              <p className="text-sky-500">{formatCents(fulfilledCents)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">waiting</p>
              <p className="text-amber-500">{formatCents(pendingCents)}</p>
            </div>
          </div>
        </div>
        <Tabs value={view} onValueChange={(value) => { setView(value as View); setLimit(pageSize); }}>
          <TabsList>
            <TabsTrigger value="counted">Counted · {counted.length}</TabsTrigger>
            {counted.some((order) => order.overpaid) && (
              <TabsTrigger value="overpaid">
                Paid above price · {counted.filter((order) => order.overpaid).length}
              </TabsTrigger>
            )}
            <TabsTrigger value="removed">Removed · {orders.length - counted.length}</TabsTrigger>
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Date</TableHead>
              <TableHead>Item</TableHead>
              <TableHead>Maker</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Value</TableHead>
              <TableHead className="w-28 pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  {view === "removed" ? "No orders removed." : "No shop orders yet."}
                </TableCell>
              </TableRow>
            )}
            {visible.slice(0, limit).map((order) => (
              <TableRow key={order.id} className={order.excluded ? "opacity-60" : undefined}>
                <TableCell className="pl-4 font-departure text-xs whitespace-nowrap text-muted-foreground">
                  {order.occurredOn.slice(0, 10)}
                </TableCell>
                <TableCell>
                  {order.itemName}
                  {order.quantity > 1 && <span className="text-muted-foreground"> ×{order.quantity}</span>}
                  {order.overpaid && !order.excluded && (
                    <p className="text-xs text-amber-600 dark:text-amber-500">
                      Paid {order.stampsSpent.toLocaleString("en-US")} stamps for an item listed at {order.listPrice.toLocaleString("en-US")}.
                      Probably a test order.
                    </p>
                  )}
                  {order.excluded && <p className="text-xs text-muted-foreground">removed: {order.excludeReason}</p>}
                </TableCell>
                <TableCell className="max-w-48 truncate text-muted-foreground">{order.who}</TableCell>
                <TableCell>
                  <Badge variant={order.status === "FULFILLED" ? "secondary" : "outline"}>
                    {order.status === "FULFILLED" ? "fulfilled" : "waiting"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right font-departure tabular-nums">{formatCents(order.valueCents)}</TableCell>
                <TableCell className="pr-4 text-right">
                  {order.excluded ? (
                    <Button variant="ghost" size="xs" disabled={pending} onClick={() => toggle(order, false)}>
                      Restore
                    </Button>
                  ) : (
                    <Button variant="ghost" size="xs" disabled={pending} onClick={() => setRemoving(order)}>
                      Remove
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {visible.length > limit && (
          <div className="flex justify-center pt-4">
            <Button variant="outline" size="sm" onClick={() => setLimit((current) => current + pageSize)}>
              Show more
            </Button>
          </div>
        )}
      </CardContent>
      <RemoveDialog
        target={removing && { title: removing.itemName, detail: `${removing.who} · ${formatCents(removing.valueCents)}` }}
        pending={pending}
        onClose={() => setRemoving(null)}
        onConfirm={(reason) => removing && toggle(removing, true, reason)}
      />
    </Card>
  );
}
