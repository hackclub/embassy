import { createHash } from "crypto";
import { prisma } from "./prisma";
import { getRequestId, getClientInfo } from "./request-id";
import { createLogger } from "./logger";
import { Prisma } from "../generated/prisma/client";

const auditLogger = createLogger({ component: "audit" });

type ActorType = "ORGANIZER" | "ADMIN" | "SYSTEM" | "RECIPIENT" | "API";

// Hash emails: correlate across rows without storing PII.
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const EMAIL_RE_G = new RegExp(EMAIL_RE.source, "g");

function emailHash(value: string): string {
  return (
    "sha256:" +
    createHash("sha256").update(value.toLowerCase().trim()).digest("hex").slice(0, 16)
  );
}

function redactValue(value: unknown, key?: string): unknown {
  if (typeof value === "string") {
    if (key && /email|recipientname/i.test(key)) return emailHash(value);
    return EMAIL_RE.test(value) ? value.replace(EMAIL_RE_G, (m) => emailHash(m)) : value;
  }
  if (Array.isArray(value)) return value.map((v) => redactValue(v));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k);
    return out;
  }
  return value;
}

/**
 * Strip control characters from free-text audit fields.
 *
 * `description`, org names and admin-supplied reasons are attacker-influenced
 * and land in both the pino `msg` field and the raw AuditLog.description
 * column. JSON encoding neutralises newlines on the stdout path, but the DB
 * column stores them verbatim, so any downstream export of the audit table to a
 * line-oriented format (CSV, `cut`, a log shipper) can be forged by injecting
 * them (CWE-117).
 */
function stripControlChars(value: string): string {
  return value.replace(/[\r\n\x00-\x1f\x7f]/g, " ");
}

function redactText(value?: string): string | undefined {
  if (value === undefined) return undefined;
  const cleaned = stripControlChars(value);
  return EMAIL_RE.test(cleaned)
    ? cleaned.replace(EMAIL_RE_G, (m) => emailHash(m))
    : cleaned;
}

export interface AuditLogParams {
  entityType: string;
  entityId: string;
  action: string;
  actor: string;
  actorType: ActorType;
  beforeValue?: unknown;
  afterValue?: unknown;
  description?: string;
  requestId?: string;
}

/**
 * Write an audit row.
 *
 * Pass `tx` to have the write join the caller's transaction. Without it the
 * insert is an independent statement, so a crash between the mutation and the
 * audit write leaves a *committed* privilege change with no trail -- and on a
 * non-idempotent action (a credit adjustment) makes the resulting 500 invite a
 * retry that double-applies it. Security-relevant mutations should always pass
 * their transaction client.
 */
export async function auditLog(params: AuditLogParams, tx?: Prisma.TransactionClient) {
  const { ip, userAgent } = await getClientInfo();
  const requestId = params.requestId ?? await getRequestId();
  const description = redactText(params.description);

  const data: Prisma.AuditLogCreateInput = {
    entityType: params.entityType,
    entityId: params.entityId,
    action: params.action,
    actor: params.actor,
    actorType: params.actorType,
    ipAddress: ip,
    userAgent,
    requestId,
    description,
  };

  if (params.beforeValue !== undefined) {
    data.beforeValue = redactValue(params.beforeValue) as Prisma.InputJsonValue;
  }
  if (params.afterValue !== undefined) {
    data.afterValue = redactValue(params.afterValue) as Prisma.InputJsonValue;
  }

  await (tx ?? prisma).auditLog.create({ data });

  auditLogger.info(
    {
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      actor: params.actor,
      actorType: params.actorType,
      requestId,
    },
    description ?? `Audit: ${params.action} on ${params.entityType}:${params.entityId}`
  );
}
/**
 * Write an audit row without ever throwing.
 *
 * For callers whose mutation committed on its own transaction. Letting the
 * audit insert fail there produced a 500 on an already-completed action, which
 * the client retries -- so one transient DB error could double-apply a credit
 * adjustment. The trade is deliberate: prefer a missing audit row over a
 * duplicated money movement, and make the gap loud so it can be reconciled.
 */
export async function auditLogSafe(params: AuditLogParams, tx?: Prisma.TransactionClient) {
  try {
    await auditLog(params, tx);
  } catch (err) {
    auditLogger.error(
      {
        entityType: params.entityType,
        entityId: params.entityId,
        action: params.action,
        actor: params.actor,
        err: err instanceof Error ? err.message : String(err),
      },
      "audit_write_failed_after_commit"
    );
  }
}
