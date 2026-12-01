import { z } from "zod";

const emailSchema = z.string().max(254).email();

export type GrantEmailResult =
  { ok: true; value: string | null } | { ok: false; error: string };

export function parseGrantEmail(raw: string): GrantEmailResult {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "") return { ok: true, value: null };
  const parsed = emailSchema.safeParse(trimmed);
  if (!parsed.success)
    return { ok: false, error: "Enter a valid email address." };
  return { ok: true, value: parsed.data };
}
