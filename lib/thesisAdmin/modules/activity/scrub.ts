import { emailHash } from "@/lib/audit";

const emailPattern = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const sensitiveKey =
  /email|name|phone|address|birth|token|secret|password|^ip|useragent|city|country|postal|zip|state|recipient|note|emergency/i;

export function scrubText(text: string): string {
  return text.replace(emailPattern, (match) => emailHash(match));
}

// details are shown to admins without pii, so personal keys are dropped and emails hashed
export function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrubText(value);
  if (value === null || typeof value !== "object") return value;
  if (depth > 4) return null;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((entry) => scrubValue(entry, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (sensitiveKey.test(key)) continue;
    out[key] = scrubValue(entry, depth + 1);
  }
  return out;
}
