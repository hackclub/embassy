export type QueueName = "manual" | "grants" | "passports";

export const queueNames: readonly QueueName[] = ["manual", "grants", "passports"];

export function parseQueue(value: string | undefined): QueueName {
  if (value === "grants" || value === "passports") return value;
  return "manual";
}

export function orderQueue(order: {
  fulfillmentMethod: string | null;
  item: { separateQueue: boolean; grantAmountCents: number | null };
}): QueueName {
  if (order.fulfillmentMethod === "GRANT") return "grants";
  if (order.item.grantAmountCents !== null) return "grants";
  return order.item.separateQueue ? "passports" : "manual";
}
