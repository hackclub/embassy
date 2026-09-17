"use server";

import { z } from "zod";
import { addWaitlistEmail } from "@/lib/waitlist";
import { headers } from "next/headers";
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export type WaitlistState = { error?: string; ok?: string } | undefined;

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Enter your email")
  .max(254, "Email is too long")
  .email("Enter a valid email");

export async function joinWaitlistAction(
  _prev: WaitlistState,
  formData: FormData,
): Promise<WaitlistState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Enter a valid email" };
  }
  try {
    const request = new Request("https://internal.invalid", { headers: await headers() });
    const quota = await rateLimit(request, RATE_LIMITS.waitlist);
    if (!quota.allowed) return { error: "Too many attempts. Please try again later." };
    await addWaitlistEmail(parsed.data);
    // Do not disclose whether this email was already registered.
    return { ok: "You're on the list. Watch your inbox." };
  } catch {
    return { error: "Couldn't save that — try again in a bit." };
  }
}
