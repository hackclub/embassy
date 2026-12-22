"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createLogger } from "@/lib/logger";
import { getCurrentUserWithRole } from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { tipReviewers } from "@/lib/services/reviewerTip.service";
import { ShopError } from "@/lib/services/shop.service";

export type TipActionResult =
  { ok: true; total: number } | { ok: false; error: string };

const tipLogger = createLogger({ component: "reviewer-tip" });

function failureMessage(error: unknown): string {
  if (error instanceof ShopError) return error.message;
  const code = (error as { code?: string } | null)?.code;
  if (code === "INSUFFICIENT_CREDITS")
    return "You don't have that many stamps.";
  // only the name and code: a database error message can quote its arguments
  tipLogger.error(
    { name: error instanceof Error ? error.name : typeof error, code },
    "reviewer_tip_failed",
  );
  return "Something went wrong. Try again.";
}

export async function sendReviewerTip(input: {
  amount: string;
  tipKey: string;
}): Promise<TipActionResult> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me/shop");

  const quota = await rateLimitIdentifier(`user:${user.id}`, {
    ...RATE_LIMITS.shopBuy,
    keyPrefix: "reviewer-tip",
  });
  if (!quota.allowed)
    return { ok: false, error: "Too many attempts. Try again later." };

  const amount = String(input?.amount ?? "");
  if (!/^\d{1,6}$/.test(amount) || Number(amount) < 1) {
    return { ok: false, error: "Pick a whole number of stamps, at least 1." };
  }

  try {
    const total = await tipReviewers({
      userId: user.id,
      amount: Number(amount),
      tipKey: String(input.tipKey ?? ""),
    });
    revalidatePath("/me/shop");
    return { ok: true, total };
  } catch (error) {
    return { ok: false, error: failureMessage(error) };
  }
}
