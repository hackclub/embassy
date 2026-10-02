export type OrderStatus = "PENDING" | "FULFILLED" | "CANCELLED";

export type QueueOrder = {
  id: string;
  quantity: number;
  creditsSpent: number;
  status: OrderStatus;
  note: string | null;
  fulfillmentNote: string | null;
  createdAt: string;
  fulfilledAt: string | null;
  cancelledAt: string | null;
  user: {
    id: string;
    name: string | null;
    email: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    addressCity: string | null;
    addressState: string | null;
    addressPostal: string | null;
    addressCountry: string | null;
  } | null;
  item: {
    id: string;
    name: string;
    price: number;
    category: string | null;
    imageUrl: string | null;
  };
  fulfilledBy: { id: string; name: string | null; email: string | null } | null;
  cancelledBy: { id: string; name: string | null; email: string | null } | null;
};

export type QueueSummary = {
  total: number;
  pending: number;
  fulfilled: number;
  cancelled: number;
  pendingCredits: number;
  unitsToShip: number;
  oldestPendingAt: string | null;
};

/** The four views the status tabs expose. */
export type StatusTab = OrderStatus | "ALL";

export const DAY_MS = 86_400_000;

/** Whole days since an order landed. The queue is judged on this. */
export function waitingDays(createdAt: string, now = Date.now()): number {
  return Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / DAY_MS));
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function relativeAge(iso: string, now = Date.now()): string {
  const days = waitingDays(iso, now);
  if (days <= 0) return "today";
  return days === 1 ? "1 day" : `${days} days`;
}

export function initialsFor(name: string | null, email: string | null): string {
  const source = name?.trim() || email?.trim() || "";
  const parts = source.split(/\s+/).filter(Boolean);
  const letters = parts
    .slice(0, 2)
    .map((part) => part[0])
    .filter(Boolean);
  if (letters.length === 0) return "?";
  return letters.join("").toUpperCase();
}

export function displayName(user: QueueOrder["user"]): string {
  return user?.name?.trim() || user?.email?.trim() || "Unknown user";
}

/**
 * TODO(backend): shop orders don't capture a delivery address of their own.
 * These are the buyer's HCA-verified identity claims, which is a person's
 * registered address rather than somewhere a prize should be posted.
 *
 * Needed: a `ShopOrder.shippingAddress` (or a JSON column) populated at
 * checkout — ideally confirmed by the buyer, since passport orders already
 * collect an address via `PassportRecipient`. Until then the drawer labels
 * these claims for what they are.
 */
export function addressLines(user: QueueOrder["user"]): string[] {
  if (!user) return [];
  return [
    user.addressLine1,
    user.addressLine2,
    [user.addressCity, user.addressState, user.addressPostal]
      .filter(Boolean)
      .join(", ") || null,
    user.addressCountry,
  ].filter((line): line is string => Boolean(line && line.trim()));
}

export type CsvRow = {
  orderId: string;
  buyer: string;
  email: string;
  address: string;
  item: string;
  quantity: number;
  credits: number;
  status: OrderStatus;
  orderedAt: string;
};

/**
 * Pick-and-pack list. Address is emitted as a single quoted field so the
 * columns stay aligned, and the leading apostrophe guards Excel against
 * interpreting a postal code or order ID as a formula.
 */
export function ordersToCsv(orders: QueueOrder[]): string {
  const rows: string[][] = [
    [
      "Order ID",
      "Buyer",
      "Email",
      "Address",
      "Item",
      "Qty",
      "Credits",
      "Status",
      "Ordered",
    ],
    ...orders.map((o) => [
      o.id,
      displayName(o.user),
      o.user?.email ?? "",
      addressLines(o.user).join(" "),
      o.item.name,
      String(o.quantity),
      String(o.creditsSpent),
      o.status,
      o.createdAt,
    ]),
  ];

  return rows
    .map((row) =>
      row
        .map((cell) => {
          const guarded = /^[\s]*[=+\-@]/.test(cell) ? `'${cell}` : cell;
          return `"${guarded.replaceAll('"', '""')}"`;
        })
        .join(","),
    )
    .join("\r\n");
}

export function downloadCsv(filename: string, csv: string): void {
  // A BOM so Excel opens the UTF-8 file without mangling buyer names.
  const blob = new Blob(["﻿", csv], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
