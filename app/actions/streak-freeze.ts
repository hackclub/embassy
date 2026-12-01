"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { LEADERBOARD_TAG } from "@/lib/constants";
import { getCurrentUserWithRole } from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { buyStreakFreeze } from "@/lib/services/streak-freeze.service";

export type FreezeFormState = { error?: string; ok?: string };

export async function buyStreakFreezeAction(
  _prev: FreezeFormState,
  _formData: FormData,
): Promise<FreezeFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) return { error: "Sign in to buy a streak freeze." };

  const quota = await rateLimitIdentifier(
    `user:${user.id}`,
    RATE_LIMITS.orders,
  );
  if (!quota.allowed) return { error: "Too many attempts. Try again later." };

  const result = await buyStreakFreeze(user.id);
  if (!result.ok) return { error: result.error };

  revalidateTag(LEADERBOARD_TAG, { expire: 0 });
  revalidatePath("/me/leaderboard");
  return { ok: "Freeze active for today." };
}
