"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import { parseGrantEmail } from "@/lib/grant-email";
import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";

export type SettingsActionState = { ok?: string; error?: string };

export async function saveGrantEmailAction(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const user = await getCurrentUserWithRole();
  if (!user) return { error: "You need to sign in again." };

  const parsed = parseGrantEmail(String(formData.get("grantEmail") ?? ""));
  if (!parsed.ok) return { error: parsed.error };

  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.orders);
  if (!quota.allowed) return { error: "Too many attempts. Try again later." };

  const existing = await prisma.user.findUnique({
    where: { id: user.id },
    select: { grantEmail: true },
  });
  const previousGrantEmail = existing?.grantEmail ?? null;

  if (previousGrantEmail !== (parsed.value ?? null)) {
    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: user.id },
        data: { grantEmail: parsed.value },
      });
      await auditLog(
        {
          entityType: "User",
          entityId: user.id,
          action: "USER_GRANT_EMAIL_CHANGED",
          actor: user.id,
          actorType: "RECIPIENT",
          beforeValue: { grantEmail: previousGrantEmail },
          afterValue: { grantEmail: parsed.value ?? null },
          description: "Changed grant email",
        },
        transaction
      );
    });
  }
  revalidatePath("/me/settings");
  return {
    ok: parsed.value ? "Saved." : "Cleared. We will use your login email.",
  };
}
