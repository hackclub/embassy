"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { BanError, banUser, unbanUser } from "@/lib/services/ban.service";
import { adminServiceActor } from "@/lib/services/serviceActor";
import type { AdminFormState } from "./admin";

const banSchema = z.object({
  userId: z.string().min(1),
  reason: z.string().trim().min(3, "Give a reason for the ban.").max(500, "Reason is too long"),
});

async function requireSuperadmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/users");
  if (!hasRole(actor.role, "SUPERADMIN")) {
    throw new BanError("Only superadmins can ban or unban users.");
  }
  const quota = await rateLimitIdentifier(`user:${actor.id}`, RATE_LIMITS.adminWrite);
  if (!quota.allowed) throw new BanError("Too many attempts. Try again later.");
  return actor;
}

function describe(summary: Awaited<ReturnType<typeof banUser>>): string {
  return (
    `Banned. Revoked ${summary.creditsRevoked} credits, cancelled ` +
    `${summary.shopOrdersCancelled} shop and ${summary.passportOrdersCancelled} passport orders, ` +
    `flagged ${summary.projectsFlagged} projects.`
  );
}

export async function banUserAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  try {
    const actor = await requireSuperadmin();
    const parsed = banSchema.safeParse({
      userId: formData.get("userId"),
      reason: formData.get("reason"),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
    }
    const summary = await banUser({
      actor: adminServiceActor(actor.id),
      targetId: parsed.data.userId,
      reason: parsed.data.reason,
    });
    revalidatePath("/admin/users");
    revalidatePath(`/admin/users/${parsed.data.userId}`);
    return { ok: describe(summary) };
  } catch (error) {
    if (error instanceof BanError) return { error: error.message };
    throw error;
  }
}

export async function unbanUserAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  try {
    const actor = await requireSuperadmin();
    const userId = z.string().min(1).safeParse(formData.get("userId"));
    if (!userId.success) return { error: "Invalid user." };
    await unbanUser({ actor: adminServiceActor(actor.id), targetId: userId.data });
    revalidatePath("/admin/users");
    revalidatePath(`/admin/users/${userId.data}`);
    return { ok: "Ban lifted. Credits, orders and project flags were not restored." };
  } catch (error) {
    if (error instanceof BanError) return { error: error.message };
    throw error;
  }
}
