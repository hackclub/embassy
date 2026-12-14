import type { Prisma } from "@/generated/prisma/client";
import { orderValueCents } from "@/lib/budget";
import { prisma } from "@/lib/prisma";
import { orderQueue } from "@/lib/shop-queue";
import { stampAmount, stampsToCents } from "../../currency";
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
    proofUrl: true,
    fulfilledAt: true,
    createdAt: true,
    updatedAt: true,
    item: {
      select: {
        id: true,
        name: true,
        category: true,
        costCents: true,
        grantAmountCents: true,
        separateQueue: true,
      },
    },
    user: { select: personSelect(pii) },
    // staff are never sent with personal data, whoever asks
    fulfilledBy: { select: personSelect(false) },
  } satisfies Prisma.ShopOrderSelect;
}

// passports and Hack Club ID orders are fulfilled in Embassy only; Thesis never sees them, and
// the shop routes refuse every change that would move an item across this line
export const embassyOnlyCategories = ["passport", "id"];

export function isEmbassyOnlyCategory(category: string | null | undefined) {
  return (
    typeof category === "string" &&
    embassyOnlyCategories.includes(category.trim().toLowerCase())
  );
}

export function isEmbassyOnlyItem(item: {
  separateQueue: boolean;
  category: string | null;
}) {
  return item.separateQueue || isEmbassyOnlyCategory(item.category);
}

export const shopOrderWhere = {
  item: {
    separateQueue: false,
    OR: [
      { category: null },
      {
        NOT: {
          OR: embassyOnlyCategories.map((category) => ({
            category: { equals: category, mode: "insensitive" as const },
          })),
        },
      },
    ],
  },
} satisfies Prisma.ShopOrderWhereInput;

export async function findShopOrder<Select extends Prisma.ShopOrderSelect>(
  id: string,
  select: Select,
) {
  return prisma.shopOrder.findFirst({
    where: { id, ...shopOrderWhere },
    select,
  });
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
  // spelled out because NOT over a null fulfillmentMethod is null in sql and dropped every unset order
  return {
    OR: [{ fulfillmentMethod: null }, { fulfillmentMethod: { not: "GRANT" } }],
    item: { grantAmountCents: null, separateQueue: queue === "passports" },
  };
}

const statusNames = {
  PENDING: "pending",
  FULFILLED: "fulfilled",
  CANCELLED: "cancelled",
} as const;

const methodNames = { SHIPPED: "shipped", GRANT: "grant" } as const;

export async function serializeOrders(rows: readonly OrderRow[], pii: boolean) {
  const [people, staff] = await Promise.all([
    serializePeople(
      rows.map((row) => row.user),
      { pii },
    ),
    serializePeople(
      rows.flatMap((row) => (row.fulfilledBy ? [row.fulfilledBy] : [])),
      { pii: false },
    ),
  ]);
  const staffById = new Map(staff.map((person) => [person.id, person]));
  return rows.map((row, index) =>
    summary(
      row,
      people[index] as Person,
      row.fulfilledBy ? (staffById.get(row.fulfilledBy.id) ?? null) : null,
    ),
  );
}

export function summary(
  row: OrderRow,
  user: Person,
  fulfilledBy: Person | null = null,
) {
  return {
    id: row.id,
    item: { id: row.item.id, name: row.item.name },
    quantity: row.quantity,
    cost: stampAmount(row.creditsSpent),
    paid_cents: stampsToCents(row.creditsSpent),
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
    fulfilled_at:
      row.status === "FULFILLED" && row.fulfilledAt
        ? row.fulfilledAt.toISOString()
        : null,
    fulfilled_by: row.status === "FULFILLED" ? fulfilledBy : null,
    category: row.item.category,
    fulfilment_method: row.fulfillmentMethod
      ? methodNames[row.fulfillmentMethod]
      : null,
    proof_url: row.proofUrl,
  };
}
