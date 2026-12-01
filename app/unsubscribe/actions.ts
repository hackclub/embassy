"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import { setSlackConsent } from "@/lib/services/slack-consent.service";

export async function unsubscribeAction(): Promise<{ ok: boolean }> {
  const user = await getCurrentUserWithRole();
  if (!user) return { ok: false };

  await setSlackConsent(user.id, "DENIED", "link");
  revalidatePath("/unsubscribe");
  return { ok: true };
}

export async function resubscribeAction(): Promise<{ ok: boolean }> {
  const user = await getCurrentUserWithRole();
  if (!user) return { ok: false };

  await setSlackConsent(user.id, "ALLOWED", "link", { clearUnreachable: true });
  revalidatePath("/unsubscribe");
  return { ok: true };
}
