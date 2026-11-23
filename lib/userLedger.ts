import { toCsv } from "@/lib/csv";

export type LedgerPerson = {
  id: string;
  displayName: string | null;
  email: string | null;
};

export type LedgerTransaction = {
  id: string;
  amount: number;
  type: "EARNED" | "SPENT" | "ADJUSTED" | "REFUNDED";
  description: string | null;
  createdAt: Date;
  submission: {
    id: string;
    title: string;
    status: string;
    createdAt: Date;
    reviewedAt: Date | null;
    ariDecision: string | null;
    ariApprovedHours: number | null;
    reviewer: LedgerPerson | null;
    project: { id: string; title: string } | null;
  } | null;
  shopOrder: {
    id: string;
    quantity: number;
    status: string;
    createdAt: Date;
    fulfilledAt: Date | null;
    fulfillmentNote: string | null;
    cancelledAt: Date | null;
    item: { name: string };
    fulfilledBy: LedgerPerson | null;
    cancelledBy: LedgerPerson | null;
  } | null;
};

export const ledgerHeader = [
  "Date",
  "Type",
  "Stamps",
  "Running balance",
  "Reason",
  "Project",
  "Project ID",
  "Submission",
  "Submission ID",
  "Submitted at",
  "Approved hours",
  "Review decision",
  "Reviewed by",
  "Reviewed at",
  "Item",
  "Quantity",
  "Order ID",
  "Ordered at",
  "Order status",
  "Fulfilled by",
  "Fulfilled at",
  "Fulfillment note",
  "Cancelled by",
  "Cancelled at",
  "Transaction ID",
];

function isoOrBlank(date: Date | null | undefined): string {
  return date ? date.toISOString() : "";
}

function personLabel(person: LedgerPerson | null): string {
  if (!person) return "";
  return person.displayName ?? person.email ?? person.id;
}

function reasonFor(transaction: LedgerTransaction): string {
  if (transaction.description) return transaction.description;
  const { submission, shopOrder } = transaction;
  if (submission) return `Approved ship: ${submission.title}`;
  if (shopOrder) {
    const verb = transaction.type === "REFUNDED" ? "Refund for" : "Bought";
    return `${verb} ${shopOrder.quantity} × ${shopOrder.item.name}`;
  }
  return "";
}

export function buildLedgerRows(transactions: LedgerTransaction[]): string[][] {
  const ordered = [...transactions].sort(
    (left, right) =>
      left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id),
  );
  let runningBalance = 0;
  return ordered.map((transaction) => {
    runningBalance += transaction.amount;
    const { submission, shopOrder } = transaction;
    return [
      transaction.createdAt.toISOString(),
      transaction.type.toLowerCase(),
      String(transaction.amount),
      String(runningBalance),
      reasonFor(transaction),
      submission?.project?.title ?? "",
      submission?.project?.id ?? "",
      submission?.title ?? "",
      submission?.id ?? "",
      isoOrBlank(submission?.createdAt),
      submission?.ariApprovedHours == null ? "" : String(submission.ariApprovedHours),
      submission ? (submission.ariDecision ?? submission.status.toLowerCase()) : "",
      personLabel(submission?.reviewer ?? null),
      isoOrBlank(submission?.reviewedAt),
      shopOrder?.item.name ?? "",
      shopOrder ? String(shopOrder.quantity) : "",
      shopOrder?.id ?? "",
      isoOrBlank(shopOrder?.createdAt),
      shopOrder?.status.toLowerCase() ?? "",
      personLabel(shopOrder?.fulfilledBy ?? null),
      isoOrBlank(shopOrder?.fulfilledAt),
      shopOrder?.fulfillmentNote ?? "",
      personLabel(shopOrder?.cancelledBy ?? null),
      isoOrBlank(shopOrder?.cancelledAt),
      transaction.id,
    ];
  });
}

export function ledgerCsv(transactions: LedgerTransaction[]): string {
  return toCsv([ledgerHeader, ...buildLedgerRows(transactions)]);
}
