"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import { parseGrantEmail } from "@/lib/grant-email";
import { prisma } from "@/lib/prisma";

export type SettingsActionState = { ok?: string; error?: string };

export async function saveGrantEmailAction(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const user = await getCurrentUserWithRole();
  if (!user) return { error: "You need to sign in again." };

  const parsed = parseGrantEmail(String(formData.get("grantEmail") ?? ""));
  if (!parsed.ok) return { error: parsed.error };

  await prisma.user.update({
    where: { id: user.id },
    data: { grantEmail: parsed.value },
  });
  revalidatePath("/me/settings");
  return {
    ok: parsed.value ? "Saved." : "Cleared. We will use your login email.",
  };
}
