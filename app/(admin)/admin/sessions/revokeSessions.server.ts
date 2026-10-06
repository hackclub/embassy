"use server";

import { redirect } from "next/navigation";
import { redis } from "@/lib/redis";
import { auditLog } from "@/lib/audit";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import {
  isAllowedOperator,
  isConfirmationPhrase,
  type RevokeSessionsResult,
} from "./revokeSessionsAction";

const EPOCH_KEY = "auth:epoch";
const EPOCH_TTL_SECONDS = 30 * 24 * 60 * 60;

// Kept out of the client component on purpose. Anything a "use client" file imports
// gets bundled for the browser, and this module reaches redis and prisma, which pull
// in pg and then node's net module that webpack cannot resolve. The guards the panel
// needs live in a separate module with no server imports.
export async function performMassSignOut(
  actor: { id: string; email: string | null | undefined; role: string },
  confirmation: string,
): Promise<RevokeSessionsResult> {
  if (!isAllowedOperator(actor.email)) {
    return { error: "This account is not permitted to sign everybody out." };
  }
  if (!hasRole(actor.role as never, "SUPERADMIN")) {
    return { error: "This action needs the superadmin role." };
  }
  if (!isConfirmationPhrase(confirmation)) {
    return { error: 'Type "i am sure about this action" exactly to continue.' };
  }

  const previousRaw = await redis.get(EPOCH_KEY);
  const previous = Number(previousRaw);
  const previousEpoch = Number.isFinite(previous) ? previous : 0;
  const now = Math.floor(Date.now() / 1000);

  // Moving it backwards would un-revoke sessions, which is the opposite of asked.
  if (previousEpoch >= now) {
    return {
      error: "The sign-out epoch is already at or ahead of now. Nothing to do.",
    };
  }

  try {
    await redis.set(EPOCH_KEY, String(now), "EX", EPOCH_TTL_SECONDS);
  } catch {
    return { error: "Could not reach the session store. Nothing was changed." };
  }

  const stored = Number(await redis.get(EPOCH_KEY));
  if (stored !== now) {
    return {
      error:
        `Wrote ${now} but read back ${stored}. Treat this as failed and check the ` +
        "session store before signing anyone in.",
    };
  }

  await auditLog({
    entityType: "User",
    entityId: actor.id,
    action: "ALL_SESSIONS_REVOKED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: {
      epoch: previousEpoch,
      revokedAt: previousEpoch
        ? new Date(previousEpoch * 1000).toISOString()
        : null,
    },
    afterValue: { epoch: stored, revokedAt: new Date(stored * 1000).toISOString() },
    description:
      "Signed out every session on the platform. Tokens issued before " +
      `${new Date(stored * 1000).toISOString()} are rejected.`,
  });

  return { ok: true, epoch: stored, at: new Date(stored * 1000).toISOString() };
}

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