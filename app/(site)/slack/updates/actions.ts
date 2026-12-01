"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import { setSlackConsent } from "@/lib/services/slack-consent.service";

export async function setUpdateDmsAction(formData: FormData): Promise<void> {
  const user = await getCurrentUserWithRole();
  if (!user) return;

  const stop = formData.get("action") === "stop";
  await setSlackConsent(user.id, stop ? "DENIED" : "ALLOWED", "web", {
    clearUnreachable: !stop,
  });
  revalidatePath("/slack/updates");
  revalidatePath("/me/settings");
}
