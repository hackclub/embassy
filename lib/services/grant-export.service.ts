import { csvCell } from "@/lib/csv";
import { prisma } from "@/lib/prisma";

export const GRANT_INVITE_MESSAGE = "Hack Club Embassy fullfillment grant";
export const GRANT_INSTRUCTIONS =
  "incase of any issue reach out to embassy orgs in #embassy";
export const GRANT_CSV_HEADER = [
  "email",
  "amount_cents",
  "purpose",
  "instructions",
  "one_time_use",
  "pre_authorization_required",
  "invite_message",
  "merchant_lock",
  "category_lock",
  "keyword_lock",
  "banned_merchants",
  "banned_categories",
];

const EMAIL_RE = /^[\w.+-]+@[\w-]+\.[\w.-]+$/;
const PURPOSE_LIMIT = 30;

export function purposeForGrantItem(name: string): string {
  let purpose = name
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/^\$\d+(?:\.\d+)?\s+/, "")
    .replace(/^\d+\$\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (purpose.length === 0) purpose = name;
  return purpose.slice(0, PURPOSE_LIMIT);
}

export interface GrantExportRow {
  email: string;
  amountCents: number;
  purpose: string;
  quantity: number;
  orderIds: string[];
}

export interface GrantExportOutcome {
  csv: string;
  rows: GrantExportRow[];
  orderIds: string[];
}

export class GrantExportError extends Error {
  issues: string[];
  constructor(issues: string[]) {
    super(
      `Can't export card grants: ${issues.length} row${
        issues.length === 1 ? "" : "s"
      } need attention.`,
    );
    this.name = "GrantExportError";
    this.issues = issues;
  }
}

function toCsvRows(rows: GrantExportRow[]): string[] {
  const lines = [GRANT_CSV_HEADER.join(",")];
  for (const row of rows) {
    const cells = [
      row.email,
      String(row.amountCents),
      row.purpose,
      GRANT_INSTRUCTIONS,
      "false",
      "true",
      GRANT_INVITE_MESSAGE,
      "",
      "",
      "",
      "",
      "",
    ];
    lines.push(cells.map(csvCell).join(","));
  }
  return lines;
}

// a sourcing fallback stores the total for the whole order, an item grant is per unit
export function grantTotalCents(order: {
  quantity: number;
  fulfillmentMethod?: string | null;
  fallbackGrantCents?: number | null;
  item: { grantAmountCents: number | null };
}): number | null {
  if (order.fulfillmentMethod === "GRANT" && order.fallbackGrantCents != null) {
    return order.fallbackGrantCents;
  }
  const perUnit = order.item.grantAmountCents;
  return perUnit === null || perUnit === undefined
    ? null
    : perUnit * order.quantity;
}

export async function listExportableGrants(
  onlyIds?: readonly string[],
  status: "PENDING" | "FULFILLED" = "PENDING",
): Promise<GrantExportRow[]> {
  const orders = await prisma.shopOrder.findMany({
    where: {
      status,
      ...(onlyIds ? { id: { in: [...onlyIds] } } : {}),
      OR: [
        { item: { grantAmountCents: { not: null } } },
        { fulfillmentMethod: "GRANT", fallbackGrantCents: { not: null } },
      ],
    },
    include: {
      item: { select: { name: true, grantAmountCents: true } },
      user: { select: { email: true, grantEmail: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const grouped = new Map<string, GrantExportRow>();
  for (const order of orders) {
    const orderCents = grantTotalCents(order);
    if (orderCents === null) continue;
    const purpose = purposeForGrantItem(order.item.name);
    const email = order.user.grantEmail ?? order.user.email ?? "";
    const key = `${email}\u0000${purpose}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.amountCents += orderCents;
      existing.quantity += order.quantity;
      existing.orderIds.push(order.id);
    } else {
      grouped.set(key, {
        email,
        amountCents: orderCents,
        purpose,
        quantity: order.quantity,
        orderIds: [order.id],
      });
    }
  }
  return [...grouped.values()];
}

export async function buildGrantCsv(
  onlyIds?: readonly string[],
  status?: "PENDING" | "FULFILLED",
): Promise<GrantExportOutcome> {
  const rows = await listExportableGrants(onlyIds, status);
  const issues: string[] = [];
  for (const [index, row] of rows.entries()) {
    const where = `Row ${index + 1} (${row.orderIds.join(", ")})`;
    if (!EMAIL_RE.test(row.email)) {
      issues.push(`${where}: invalid email "${row.email}".`);
    }
    if (!Number.isInteger(row.amountCents) || row.amountCents <= 0) {
      issues.push(`${where}: missing or invalid grant amount.`);
    }
    if (row.purpose.length === 0) {
      issues.push(`${where}: could not build a purpose.`);
    }
  }
  if (issues.length > 0) throw new GrantExportError(issues);

  const csv = toCsvRows(rows).join("\r\n");
  return { csv, rows, orderIds: rows.flatMap((row) => row.orderIds) };
}
