import { prisma } from "@/lib/prisma";
import { ApiError, invalid, jsonHeaders } from "./errors";
import { pruneOccasionally } from "./prune";
import type { HttpMethod } from "./types";

export const idempotencyTtlMs = 24 * 60 * 60 * 1000;
export const idempotencyStuckMs = 10 * 60 * 1000;

const inProgressMessage = "That request is in progress, retry later.";

const keyPattern = /^[A-Za-z0-9_-]{8,128}$/;

export const mutatingMethods: readonly HttpMethod[] = [
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
];

export function isMutating(method: string): boolean {
  return (mutatingMethods as readonly string[]).includes(method);
}

export function requireIdempotencyKey(value: string): string {
  if (!keyPattern.test(value)) {
    throw invalid(
      "Send an idempotency-key of 8 to 128 characters: letters, digits, _ or -.",
      "idempotency-key",
    );
  }
  return value;
}

export interface IdempotencyRequest {
  keyId: string;
  key: string;
  method: string;
  path: string;
  bodyHash: string;
  actor: string;
  role: string;
  pii: boolean;
  mutatesMoney?: boolean;
}

export type IdempotencyStart =
  { kind: "fresh" } | { kind: "replay"; response: Response };

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function storedResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...jsonHeaders, "idempotent-replayed": "true" },
  });
}

export async function startIdempotent(
  request: IdempotencyRequest,
  now = new Date(),
): Promise<IdempotencyStart> {
  const where = { keyId_key: { keyId: request.keyId, key: request.key } };
  const cutoff = new Date(now.getTime() - idempotencyTtlMs);
  const stuckCutoff = new Date(now.getTime() - idempotencyStuckMs);
  // a stuck RUNNING money row may have committed, so only the ttl removes it
  await prisma.thesisAdminIdempotency.deleteMany({
    where: {
      keyId: request.keyId,
      key: request.key,
      OR: [
        { createdAt: { lt: cutoff } },
        ...(request.mutatesMoney
          ? []
          : [{ state: "RUNNING" as const, createdAt: { lt: stuckCutoff } }]),
      ],
    },
  });
  try {
    await prisma.thesisAdminIdempotency.create({
      data: {
        keyId: request.keyId,
        key: request.key,
        method: request.method,
        path: request.path,
        bodyHash: request.bodyHash,
        actor: request.actor,
        role: request.role,
        pii: request.pii,
        createdAt: now,
      },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await prisma.thesisAdminIdempotency.findUnique({ where });
    if (!existing) throw new ApiError("in_progress", inProgressMessage);
    const same =
      existing.method === request.method &&
      existing.path === request.path &&
      existing.bodyHash === request.bodyHash &&
      existing.actor === request.actor &&
      existing.role === request.role &&
      existing.pii === request.pii;
    if (!same) {
      throw new ApiError(
        "idempotency_conflict",
        "That idempotency-key was already used for a different request.",
      );
    }
    if (existing.state !== "DONE" || existing.status === null) {
      throw new ApiError("in_progress", inProgressMessage);
    }
    return {
      kind: "replay",
      response: storedResponse(existing.status, existing.responseBody),
    };
  }
  pruneOccasionally("idempotency", () =>
    prisma.thesisAdminIdempotency.deleteMany({
      where: { createdAt: { lt: cutoff } },
    }),
  );
  return { kind: "fresh" };
}

export async function finishIdempotent(
  request: Pick<IdempotencyRequest, "keyId" | "key">,
  status: number,
  body: unknown,
): Promise<void> {
  await prisma.thesisAdminIdempotency.update({
    where: { keyId_key: { keyId: request.keyId, key: request.key } },
    data: { state: "DONE", status, responseBody: body as object },
  });
}

export async function abandonIdempotent(
  request: Pick<IdempotencyRequest, "keyId" | "key">,
): Promise<void> {
  await prisma.thesisAdminIdempotency.deleteMany({
    where: { keyId: request.keyId, key: request.key },
  });
}
