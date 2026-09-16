import { createHash } from "crypto";
import { prisma } from "./prisma";
import { getRequestId, getClientInfo } from "./request-id";
import { createLogger } from "./logger";
import { Prisma } from "../generated/prisma/client";

const auditLogger = createLogger({ component: "audit" });

type ActorType = "ORGANIZER" | "ADMIN" | "SYSTEM" | "RECIPIENT" | "API";

// Audit trails copy emails into before/after/diff payloads. Store a one-way
// hash instead: `sha256:<16>` still lets you correlate the same address across
// rows without keeping the address (PII) at rest in the log.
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
    if (key && /email/i.test(key)) return emailHash(value);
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

function redactText(value?: string): string | undefined {
  if (value === undefined) return undefined;
  return EMAIL_RE.test(value) ? value.replace(EMAIL_RE_G, (m) => emailHash(m)) : value;
}

export async function auditLog(params: {
  entityType: string;
  entityId: string;
  action: string;
  actor: string;
  actorType: ActorType;
  beforeValue?: unknown;
  afterValue?: unknown;
  description?: string;
  requestId?: string;
}) {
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

  await prisma.auditLog.create({ data });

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