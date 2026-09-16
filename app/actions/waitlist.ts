"use server";

import { z } from "zod";
import { addWaitlistEmail } from "@/lib/waitlist";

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
    const result = await addWaitlistEmail(parsed.data);
    return result === "added"
      ? { ok: "You're on the list. Watch your inbox." }
      : { ok: "You're already on the list." };
  } catch {
    return { error: "Couldn't save that — try again in a bit." };
  }
}
