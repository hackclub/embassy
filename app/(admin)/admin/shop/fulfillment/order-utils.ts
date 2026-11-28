import { preferredName } from "@/lib/user-name";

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
  internalCostCents: number | null;
  sourcingUrl: string | null;
  sourcingNotes: string | null;
  fulfillmentMethod: "SHIPPED" | "GRANT" | null;
  actualCostCents: number | null;
  fallbackGrantCents: number | null;
  fallbackGrantReason: string | null;
  itemGrantCents: number | null;
  user: {
    id: string;
    displayName: string | null;
    name: string | null;
    email: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    addressCity: string | null;
    addressState: string | null;
    addressPostal: string | null;
    addressCountry: string | null;
    phoneNumber: string | null;
  } | null;
  item: {
    id: string;
    name: string;
    price: number;
    category: string | null;
    imageUrl: string | null;
  };
  fulfilledBy: {
    id: string;
    displayName: string | null;
    name: string | null;
    email: string | null;
  } | null;
  cancelledBy: {
    id: string;
    displayName: string | null;
    name: string | null;
    email: string | null;
  } | null;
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

export type StatusTab = OrderStatus | "ALL";

export const DAY_MS = 86_400_000;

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
  return preferredName(user, "Unknown user");
}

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

export function addressBlock(user: QueueOrder["user"]): string {
  if (!user) return "";
  const lines = addressLines(user);
  if (lines.length === 0) return "";
  const recipient = user.name ?? user.displayName;
  return [recipient, ...lines, user.phoneNumber]
    .filter((line): line is string => Boolean(line && line.trim()))
    .join("\n");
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
