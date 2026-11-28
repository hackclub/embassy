export type QueueName = "normal" | "passports";

export function parseQueue(value: string | undefined): QueueName {
  return value === "passports" ? "passports" : "normal";
}
