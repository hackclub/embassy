import { prisma } from "@/lib/prisma";
import { fetchWithTimeout } from "@/lib/http";
import { isUnifiedEnabled } from "@/lib/unified";
import { participantWhere } from "./budgetStamps.service";
import { fetchHcbOrganization, fetchHcbTransactions, hcbOrgSlug } from "@/lib/hcb";
import {
  categorizeHcbTransaction,
  isOverpaidOrder,
  orderValueCents,
  summarizeBudget,
  type BudgetCategoryName,
} from "@/lib/budget";

export const syncStateId = "default";
const hoursField = "Optional - Override Hours Spent";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : "unknown error";
}

export type HcbSyncResult =
  | { ok: true; created: number; updated: number; total: number }
  | { ok: false; error: string };

export async function syncHcb(): Promise<HcbSyncResult> {
  const slug = hcbOrgSlug();
  if (!slug) return { ok: false, error: "Set HCB_ORG_SLUG to sync from HCB." };

  try {
    const [organization, transactions] = await Promise.all([
      fetchHcbOrganization(slug),
      fetchHcbTransactions(slug),
    ]);

    const existing = await prisma.budgetEntry.findMany({
      where: { hcbTransactionId: { in: transactions.map((transaction) => transaction.id) } },
      select: { hcbTransactionId: true },
    });
    const known = new Set(existing.map((row) => row.hcbTransactionId));

    let created = 0;
    for (const transaction of transactions) {
      const shared = {
        amountCents: transaction.amountCents,
        memo: transaction.memo,
        occurredOn: new Date(`${transaction.date}T00:00:00Z`),
        pending: transaction.pending,
        receiptMissing: transaction.receiptMissing,
        hcbUrl: transaction.url,
      };
      // upsert keeps re-runs idempotent and never touches a hand-set category or exclusion
      await prisma.budgetEntry.upsert({
        where: { hcbTransactionId: transaction.id },
        create: {
          ...shared,
          source: "HCB",
          hcbTransactionId: transaction.id,
          category: categorizeHcbTransaction(transaction),
        },
        update: shared,
      });
      if (!known.has(transaction.id)) created++;
    }

    await prisma.budgetSyncState.upsert({
      where: { id: syncStateId },
      create: {
        id: syncStateId,
        hcbSyncedAt: new Date(),
        hcbBalanceCents: organization.balanceCents,
        hcbTotalRaisedCents: organization.totalRaisedCents,
        hcbError: null,
      },
      update: {
        hcbSyncedAt: new Date(),
        hcbBalanceCents: organization.balanceCents,
        hcbTotalRaisedCents: organization.totalRaisedCents,
        hcbError: null,
      },
    });
    return { ok: true, created, updated: transactions.length - created, total: transactions.length };
  } catch (error) {
    const message = errorMessage(error);
    await prisma.budgetSyncState.upsert({
      where: { id: syncStateId },
      create: { id: syncStateId, hcbError: message },
      update: { hcbError: message },
    });
    return { ok: false, error: message };
  }
}

export type AirtableHoursResult =
  | { ok: true; hours: number; records: number }
  | { ok: false; error: string };

async function fetchUnifiedHours(): Promise<{ hours: number; records: number }> {
  const key = process.env.UNIFIED_AIRTABLE_API_KEY!;
  const base = process.env.UNIFIED_AIRTABLE_BASE_ID!;
  const table = process.env.UNIFIED_SUBMISSIONS_TABLE_ID!;
  let hours = 0;
  let records = 0;
  let offset: string | undefined;
  do {
    const params = new URLSearchParams({ pageSize: "100" });
    params.append("fields[]", hoursField);
    if (offset) params.set("offset", offset);
    const response = await fetchWithTimeout(
      `https://api.airtable.com/v0/${encodeURIComponent(base)}/${encodeURIComponent(table)}?${params}`,
      { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" },
    );
    if (!response.ok) throw new Error(`Airtable ${response.status}: ${response.statusText}`);
    const page = (await response.json()) as {
      records?: Array<{ fields?: Record<string, unknown> }>;
      offset?: string;
    };
    for (const record of page.records ?? []) {
      records++;
      const value = record.fields?.[hoursField];
      if (typeof value === "number" && Number.isFinite(value)) hours += value;
    }
    offset = page.offset;
  } while (offset);
  return { hours: Math.round(hours * 100) / 100, records };
}

export async function syncAirtableHours(): Promise<AirtableHoursResult> {
  if (!isUnifiedEnabled() || !process.env.UNIFIED_SUBMISSIONS_TABLE_ID) {
    return { ok: false, error: "Unified Airtable is not configured." };
  }
  try {
    const { hours, records } = await fetchUnifiedHours();
    const data = {
      airtableHours: hours,
      airtableRecords: records,
      airtableSyncedAt: new Date(),
      airtableError: null,
    };
    await prisma.budgetSyncState.upsert({
      where: { id: syncStateId },
      create: { id: syncStateId, ...data },
      update: data,
    });
    return { ok: true, hours, records };
  } catch (error) {
    const message = errorMessage(error);
    await prisma.budgetSyncState.upsert({
      where: { id: syncStateId },
      create: { id: syncStateId, airtableError: message },
      update: { airtableError: message },
    });
    return { ok: false, error: message };
  }
}

export async function databaseShippedHours(): Promise<{
  hours: number;
  submissions: number;
  zineHours: number;
  zineSubmissions: number;
}> {
  const shipped = await prisma.submission.findMany({
    where: { unifiedSentAt: { not: null } },
    select: { ariApprovedHours: true, hackatimeHours: true, zineBonus: true },
  });
  const hoursOf = (row: (typeof shipped)[number]) => row.ariApprovedHours ?? row.hackatimeHours ?? 0;
  const hours = shipped.reduce((sum, row) => sum + hoursOf(row), 0);
  const zineRows = shipped.filter((row) => row.zineBonus);
  const zineHours = zineRows.reduce((sum, row) => sum + hoursOf(row), 0);
  return {
    hours: Math.round(hours * 100) / 100,
    submissions: shipped.length,
    zineHours: Math.round(zineHours * 100) / 100,
    zineSubmissions: zineRows.length,
  };
}

export async function loadBudgetOverview() {
  const [state, entries, orders, exclusions, database, wallets, openGifts] = await Promise.all([
    prisma.budgetSyncState.findUnique({ where: { id: syncStateId } }),
    prisma.budgetEntry.findMany({ orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }] }),
    prisma.shopOrder.findMany({
      where: { status: { in: ["PENDING", "FULFILLED"] } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        quantity: true,
        creditsSpent: true,
        createdAt: true,
        fulfilledAt: true,
        actualCostCents: true,
        fallbackGrantCents: true,
        item: { select: { name: true, price: true, grantAmountCents: true, costCents: true } },
        user: { select: { displayName: true, name: true, email: true } },
      },
    }),
    prisma.budgetOrderExclusion.findMany(),
    databaseShippedHours(),
    prisma.user.aggregate({
      where: { ...participantWhere(), creditsBalance: { gt: 0 } },
      _sum: { creditsBalance: true },
      _count: { _all: true },
    }),
    prisma.shopGift.aggregate({
      where: { redeemedAt: null, canceledAt: null, sender: { ...participantWhere(), bannedAt: null } },
      _sum: { creditsSpent: true },
    }),
  ]);

  const excludedOrders = new Map(exclusions.map((row) => [row.shopOrderId, row]));
  const orderRows = orders.map((order) => ({
    id: order.id,
    status: order.status,
    itemName: order.item.name,
    who: order.user.displayName ?? order.user.name ?? order.user.email ?? "unknown",
    quantity: order.quantity,
    valueCents: orderValueCents({
      creditsSpent: order.creditsSpent,
      quantity: order.quantity,
      grantAmountCents: order.item.grantAmountCents,
      actualCostCents: order.actualCostCents,
      fallbackGrantCents: order.fallbackGrantCents,
      itemCostCents: order.item.costCents,
    }),
    stampsSpent: order.creditsSpent,
    listPrice: order.item.price * Math.max(1, order.quantity),
    overpaid: isOverpaidOrder({ creditsSpent: order.creditsSpent, quantity: order.quantity, listPrice: order.item.price }),
    occurredOn: (order.fulfilledAt ?? order.createdAt).toISOString(),
    excluded: excludedOrders.has(order.id),
    excludeReason: excludedOrders.get(order.id)?.reason ?? null,
  }));
  const liveOrders = orderRows.filter((order) => !order.excluded);
  const fulfilledOrderCents = liveOrders
    .filter((order) => order.status === "FULFILLED")
    .reduce((sum, order) => sum + order.valueCents, 0);
  const pendingOrderCents = liveOrders
    .filter((order) => order.status === "PENDING")
    .reduce((sum, order) => sum + order.valueCents, 0);

  const shippedHours = state?.airtableHours ?? database.hours;
  const summary = summarizeBudget({
    shippedHours,
    zineHours: database.zineHours,
    entries: entries.map((entry) => ({
      amountCents: entry.amountCents,
      category: entry.category as BudgetCategoryName,
      excluded: entry.excludedAt !== null,
    })),
    fulfilledOrderCents,
    pendingOrderCents,
    // stamps paid into unredeemed gifts are still owed an item
    walletCredits: (wallets._sum.creditsBalance ?? 0) + (openGifts._sum.creditsSpent ?? 0),
  });

  return {
    state,
    entries,
    orderRows,
    summary,
    database,
    walletCredits: wallets._sum.creditsBalance ?? 0,
    walletHolders: wallets._count._all,
  };
}

export type BudgetOverview = Awaited<ReturnType<typeof loadBudgetOverview>>;
