import logger from "@/lib/logger";
import { RATE_LIMITS, rateLimit, rateLimitIdentifier } from "@/lib/rate-limit";
import {
  assertNotSelf,
  recordAdminAudit,
  resolveActorUser,
  type ResolvedActor,
} from "./actor";
import { assertAuthorized } from "./authorize";
import {
  ApiError,
  errorBody,
  errorResponse,
  invalid,
  isNothingWritten,
  jsonResponse,
} from "./errors";
import {
  abandonIdempotent,
  finishIdempotent,
  isMutating,
  requireIdempotencyKey,
  startIdempotent,
} from "./idempotency";
import type { AdminContext, AdminModule } from "./module";
import { canonicalQuery } from "./signing";
import { adminModules } from "./modules";
import { assertKnownMethod, resolveRoute } from "./router";
import {
  isAdminApiEnabled,
  verifySignedRequest,
  type VerifiedRequest,
} from "./verify";
import { parseFields, parseQuery } from "./validation";
import type { AdminResult } from "./types";

const internalMessage = "Something went wrong on our side.";

const keyRateLimit = {
  windowMs: 60_000,
  maxRequests: 1200,
  keyPrefix: "thesis-admin",
  failOpen: true,
};

function throwIfLimited(limited: {
  allowed: boolean;
  resetTime: number;
}): void {
  if (limited.allowed) return;
  const retryAfter = Math.max(
    1,
    Math.ceil((limited.resetTime - Date.now()) / 1000),
  );
  throw new ApiError("rate_limited", "Too many requests.", undefined, {
    "retry-after": String(retryAfter),
  });
}

function parseJsonBody(body: Uint8Array): Record<string, unknown> {
  if (body.byteLength === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    throw invalid("The body must be a JSON object.", "body");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw invalid("The body must be a JSON object.", "body");
  }
  return parsed as Record<string, unknown>;
}

function buildContext(
  verified: VerifiedRequest,
  params: Record<string, string>,
  query: object,
  body: object,
): AdminContext {
  let actor: Promise<ResolvedActor> | null = null;
  const resolveActor = () => (actor ??= resolveActorUser(verified.claims));
  return {
    claims: verified.claims,
    params,
    query,
    body,
    actor: resolveActor,
    audit: async (entry) =>
      recordAdminAudit(verified.claims, await resolveActor(), entry),
    assertNotSelf: async (targetUserId, message) =>
      assertNotSelf(await resolveActor(), targetUserId, message),
  };
}

// a failed write leaves the row RUNNING, so a retry gets in_progress, never a re-run
async function settleIdempotent(
  idempotency: { keyId: string; key: string },
  status: number,
  body: unknown,
): Promise<void> {
  try {
    await finishIdempotent(idempotency, status, body);
  } catch (error) {
    logger.error(
      { err: error instanceof Error ? error.message : String(error) },
      "thesis_admin_idempotency_finish_failed",
    );
  }
}

async function runRoute(
  request: Request,
  verified: VerifiedRequest,
  modules: readonly AdminModule[],
): Promise<Response> {
  const method = assertKnownMethod(request.method);
  const { route, adminModule, params } = resolveRoute(
    modules,
    method,
    verified.path,
  );
  assertAuthorized(verified.claims, {
    method,
    minRole: route.minRole,
    superadminOnly:
      adminModule?.superadminActions?.includes(route.action) ?? false,
    systemOk: route.systemOk,
  });

  let idempotency: { keyId: string; key: string } | null = null;
  if (isMutating(method)) {
    const key = requireIdempotencyKey(verified.idempotencyKey);
    const start = await startIdempotent({
      keyId: verified.claims.keyId,
      key,
      method,
      path: `${verified.path}${verified.rawQuery ? `?${verified.rawQuery}` : ""}`,
      bodyHash: verified.bodyHash,
      actor: verified.claims.actor,
      role: verified.claims.role,
      pii: verified.claims.pii,
      mutatesMoney: route.mutatesMoney,
    });
    if (start.kind === "replay") return start.response;
    idempotency = { keyId: verified.claims.keyId, key };
  }

  let handlerStarted = false;
  let result: AdminResult;
  try {
    const query = parseQuery(
      route.query,
      new URLSearchParams(canonicalQuery(verified.rawQuery)),
    );
    const input = parseJsonBody(verified.body);
    if (!route.body && Object.keys(input).length > 0)
      throw invalid("This route takes no body.", "body");
    const body = route.body ? parseFields(route.body, input) : {};
    handlerStarted = true;
    result = await route.handler(buildContext(verified, params, query, body));
  } catch (error) {
    if (error instanceof ApiError) {
      if (idempotency)
        await settleIdempotent(idempotency, error.status, errorBody(error));
      throw error;
    }
    if (idempotency) {
      if (!handlerStarted || isNothingWritten(error)) {
        await abandonIdempotent(idempotency).catch(() => undefined);
      } else {
        // the handler may have committed, so a retry replays this answer
        await settleIdempotent(
          idempotency,
          500,
          errorBody(new ApiError("internal", internalMessage)),
        );
      }
    }
    throw error;
  }
  if (idempotency)
    await settleIdempotent(idempotency, result.status, result.body);
  return jsonResponse(result.status, result.body);
}

export async function handleThesisRequest(
  request: Request,
  modules: readonly AdminModule[] = adminModules,
): Promise<Response> {
  if (!isAdminApiEnabled()) return new Response(null, { status: 404 });
  try {
    throwIfLimited(await rateLimit(request, RATE_LIMITS.thesisAdminIp));
    const verified = await verifySignedRequest(request);
    throwIfLimited(
      await rateLimitIdentifier(verified.claims.keyId, keyRateLimit),
    );
    return await runRoute(request, verified, modules);
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error);
    logger.error(
      {
        err: error instanceof Error ? error.message : String(error),
        path: new URL(request.url).pathname,
      },
      "thesis_admin_unhandled",
    );
    return errorResponse(new ApiError("internal", internalMessage));
  }
}
