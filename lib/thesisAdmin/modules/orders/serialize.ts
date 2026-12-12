import type { Prisma } from "@/generated/prisma/client";
import { orderValueCents } from "@/lib/budget";
import { orderQueue } from "@/lib/shop-queue";
import { stampAmount } from "../../currency";
import { personSelect, serializePeople, type Person } from "../../person";

export function orderSelect(pii: boolean) {
  return {
    id: true,
    quantity: true,
    creditsSpent: true,
    status: true,
    note: true,
    fulfillmentNote: true,
    fulfillmentMethod: true,
    actualCostCents: true,
    fallbackGrantCents: true,
    region: true,
    createdAt: true,
    updatedAt: true,
    item: {
      select: {
        id: true,
        name: true,
        costCents: true,
        grantAmountCents: true,
        separateQueue: true,
      },
    },
    user: { select: personSelect(pii) },
  } satisfies Prisma.ShopOrderSelect;
}

export type OrderRow = Prisma.ShopOrderGetPayload<{
  select: ReturnType<typeof orderSelect>;
}>;

export function queueWhere(
  queue: "manual" | "grants" | "passports",
): Prisma.ShopOrderWhereInput {
  const grants: Prisma.ShopOrderWhereInput = {
    OR: [
      { fulfillmentMethod: "GRANT" },
      { item: { grantAmountCents: { not: null } } },
    ],
  };
  if (queue === "grants") return grants;
  return { NOT: grants, item: { separateQueue: queue === "passports" } };
}

const statusNames = {
  PENDING: "pending",
  FULFILLED: "fulfilled",
  CANCELLED: "cancelled",
} as const;

export async function serializeOrders(rows: readonly OrderRow[], pii: boolean) {
  const people = await serializePeople(
    rows.map((row) => row.user),
    { pii },
  );
  return rows.map((row, index) => summary(row, people[index] as Person));
}

export function summary(row: OrderRow, user: Person) {
  return {
    id: row.id,
    item: { id: row.item.id, name: row.item.name },
    quantity: row.quantity,
    cost: stampAmount(row.creditsSpent),
    value_cents: orderValueCents({
      creditsSpent: row.creditsSpent,
      quantity: row.quantity,
      grantAmountCents: row.item.grantAmountCents,
      actualCostCents: row.actualCostCents,
      fallbackGrantCents: row.fallbackGrantCents,
      itemCostCents: row.item.costCents,
    }),
    region: row.region,
    status: statusNames[row.status],
    status_note: row.note ?? "",
    queue: orderQueue(row),
    user,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    has_fulfilment_note: Boolean(row.fulfillmentNote),
  };
}
