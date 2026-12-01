"use server";

import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import { performMassSignOut } from "./revokeSessions";

export async function revokeAllSessionsAction(
  _prev: { error?: string; ok?: string } | undefined,
  formData: FormData,
): Promise<{ error?: string; ok?: string }> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");

  const result = await performMassSignOut(
    { id: actor.id, email: actor.email, role: actor.role },
    String(formData.get("confirmation") ?? ""),
  );

  if ("error" in result) return { error: result.error };
  return {
    ok: `Everyone is signed out. Sessions issued before ${result.at} no longer work.`,
  };
}
