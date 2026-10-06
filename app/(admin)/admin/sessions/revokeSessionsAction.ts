import { redirect } from "next/navigation";
import { redis } from "@/lib/redis";
import { auditLog } from "@/lib/audit";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";

// One named account, not a role. Being a superadmin is necessary but not
// sufficient, because this is irreversible for every maker on the platform and
// there is no undo. The role check is a second gate, not the only one.
const ALLOWED_EMAIL = "cloudglides@proton.me";

const EPOCH_KEY = "auth:epoch";
const EPOCH_TTL_SECONDS = 30 * 24 * 60 * 60;
const CONFIRMATION = "i am sure about this action";

export type RevokeSessionsResult =
  | { ok: true; epoch: number; at: string }
  | { error: string };

function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isConfirmationPhrase(text: string): boolean {
  return normalise(text) === CONFIRMATION;
}

export function isAllowedOperator(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase() === ALLOWED_EMAIL;
}

// Kept separate from the action so it can be tested without a session or redis.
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

  if (previousEpoch >= now) {
    return { error: "The sign-out epoch is already at or ahead of now. Nothing to do." };
  }

  try {
    await redis.set(EPOCH_KEY, String(now), "EX", EPOCH_TTL_SECONDS);
  } catch {
    return { error: "Could not reach the session store. Nothing was changed." };
  }

  const stored = Number(await redis.get(EPOCH_KEY));
  if (stored !== now) {
    return {
      error: `Wrote ${now} but read back ${stored}. Sessions may be in an unknown state, treat this as failed.`,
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