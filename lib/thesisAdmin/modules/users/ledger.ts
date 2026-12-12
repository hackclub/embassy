import { prisma } from "@/lib/prisma";
import { unknownActorTag } from "@/lib/services/creditAdjustment.service";
import { stampAmount } from "../../currency";
import { buildPage, pageWindow, type PageQuery } from "../../pagination";
import { peopleById } from "../shared/people";

export interface LedgerRow {
  id: string;
  amount: number;
  type: string;
  description: string | null;
  submissionId: string | null;
  shopOrderId: string | null;
  createdAt: Date;
}

export const ledgerSelect = {
  id: true,
  amount: true,
  type: true,
  description: true,
  submissionId: true,
  shopOrderId: true,
  createdAt: true,
} as const;

const notePattern = /^([a-z0-9]{20,32}|thesis): ([\s\S]*)$/;

// adjustments are written as "<user id>: <reason>", see adjustmentNote
function splitNote(description: string | null): {
  byId: string | null;
  reason: string;
} {
  const match = description ? notePattern.exec(description) : null;
  if (!match) return { byId: null, reason: description ?? "" };
  const [, who, reason] = match;
  return {
    byId: who === unknownActorTag ? null : (who ?? null),
    reason: reason ?? "",
  };
}

export async function serializeLedger(
  rows: readonly LedgerRow[],
  pii: boolean,
) {
  const parsed = rows.map((row) => ({
    row,
    note: row.type === "ADJUSTED" ? splitNote(row.description) : null,
  }));
  const people = await peopleById(
    parsed.flatMap((entry) => (entry.note?.byId ? [entry.note.byId] : [])),
    pii,
  );
  return parsed.map(({ row, note }) => ({
    id: row.id,
    amount: stampAmount(row.amount),
    kind: row.type.toLowerCase(),
    reason: note ? note.reason : (row.description ?? ""),
    by: note?.byId ? (people.get(note.byId) ?? null) : null,
    ref: row.submissionId ?? row.shopOrderId ?? null,
    at: row.createdAt.toISOString(),
  }));
}

export async function ledgerPage(
  userId: string,
  query: PageQuery,
  pii: boolean,
) {
  const window = pageWindow(query);
  const [rows, total] = await Promise.all([
    prisma.creditTransaction.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: window.offset,
      take: window.limit + 1,
      select: ledgerSelect,
    }),
    prisma.creditTransaction.count({ where: { userId } }),
  ]);
  const page = buildPage(rows, window, total);
  return { ...page, data: await serializeLedger(page.data, pii) };
}
