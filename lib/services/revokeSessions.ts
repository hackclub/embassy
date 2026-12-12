import { redis } from "@/lib/redis";
import { auditLog } from "@/lib/audit";
import { hasRole } from "@/lib/org";

const EPOCH_KEY = "auth:epoch";
const EPOCH_TTL_SECONDS = 30 * 24 * 60 * 60;

export type RevokeSessionsResult =
  | { ok: true; epoch: number; at: string }
  | { error: string; kind: "forbidden" | "invalid" | "conflict" };

function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isConfirmationPhrase(text: string): boolean {
  return normalise(text) === "i am sure about this action";
}

export function isAllowedOperator(email: string | null | undefined): boolean {
  const allowed = (process.env.MASS_SIGNOUT_ALLOWED_EMAIL ?? "")
    .trim()
    .toLowerCase();
  if (!allowed) return false;
  return (email ?? "").trim().toLowerCase() === allowed;
}

export async function performMassSignOut(
  actor: {
    id: string;
    email: string | null | undefined;
    role: string;
    actorType?: "ADMIN" | "API";
    auditExtra?: Record<string, unknown>;
  },
  confirmation: string,
): Promise<RevokeSessionsResult> {
  if (!isAllowedOperator(actor.email)) {
    return {
      error: "This account is not permitted to sign everybody out.",
      kind: "forbidden",
    };
  }
  if (!hasRole(actor.role as never, "SUPERADMIN")) {
    return { error: "This action needs the superadmin role.", kind: "forbidden" };
  }
  if (!isConfirmationPhrase(confirmation)) {
    return {
      error: 'Type "i am sure about this action" exactly to continue.',
      kind: "invalid",
    };
  }

  const previousRaw = await redis.get(EPOCH_KEY);
  const previous = Number(previousRaw);
  const previousEpoch = Number.isFinite(previous) ? previous : 0;
  const now = Math.floor(Date.now() / 1000);

  if (previousEpoch >= now) {
    return {
      error: "The sign-out epoch is already at or ahead of now. Nothing to do.",
      kind: "conflict",
    };
  }

  try {
    await redis.set(EPOCH_KEY, String(now), "EX", EPOCH_TTL_SECONDS);
  } catch {
    return {
      error: "Could not reach the session store. Nothing was changed.",
      kind: "conflict",
    };
  }

  const stored = Number(await redis.get(EPOCH_KEY));
  if (stored !== now) {
    return {
      error:
        `Wrote ${now} but read back ${stored}. Treat this as failed and check the ` +
        "session store before signing anyone in.",
      kind: "conflict",
    };
  }

  await auditLog({
    entityType: "User",
    entityId: actor.id,
    action: "ALL_SESSIONS_REVOKED",
    actor: actor.id,
    actorType: actor.actorType ?? "ADMIN",
    beforeValue: {
      epoch: previousEpoch,
      revokedAt: previousEpoch
        ? new Date(previousEpoch * 1000).toISOString()
        : null,
    },
    afterValue: {
      epoch: stored,
      revokedAt: new Date(stored * 1000).toISOString(),
      ...actor.auditExtra,
    },
    description:
      "Signed out every session on the platform. Tokens issued before " +
      `${new Date(stored * 1000).toISOString()} are rejected.`,
  });

  return { ok: true, epoch: stored, at: new Date(stored * 1000).toISOString() };
}
