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
  orderId: string;
  email: string;
  amountCents: number;
  purpose: string;
  quantity: number;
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

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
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

export async function listExportableGrants(): Promise<GrantExportRow[]> {
  const orders = await prisma.shopOrder.findMany({
    where: { status: "PENDING", item: { grantAmountCents: { not: null } } },
    include: {
      item: { select: { name: true, grantAmountCents: true } },
      user: { select: { email: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  return orders.flatMap((order) => {
    const amountCents = order.item.grantAmountCents;
    if (amountCents === null || amountCents === undefined) return [];
    const purpose = purposeForGrantItem(order.item.name);
    const email = order.user.email ?? "";
    return Array.from({ length: order.quantity }, () => ({
      orderId: order.id,
      email,
      amountCents,
      purpose,
      quantity: order.quantity,
    }));
  });
}

export async function buildGrantCsv(): Promise<GrantExportOutcome> {
  const rows = await listExportableGrants();
  const issues: string[] = [];
  for (const [index, row] of rows.entries()) {
    const where = `Row ${index + 1} (${row.orderId})`;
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
  return { csv, rows, orderIds: rows.map((row) => row.orderId) };
}
