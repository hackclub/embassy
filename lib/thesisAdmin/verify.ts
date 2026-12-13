import { randomBytes } from "node:crypto";
import { readBodyWithLimit, BodyTooLargeError } from "@/lib/http";
import { ApiError, forbidden, invalid, unauthorized } from "./errors";
import { claimNonce } from "./nonceStore";
import {
  hashBody,
  parseSecrets,
  signRequest,
  signaturesMatch,
  type SigningInput,
} from "./signing";
import { adminRoles, type AdminClaims, type AdminRole } from "./types";

export const maxBodyBytes = 1024 * 1024;
export const timestampToleranceSeconds = 300;

const unknownKeySecret = randomBytes(32).toString("hex");

export interface VerifiedRequest {
  claims: AdminClaims;
  path: string;
  rawQuery: string;
  method: string;
  body: Uint8Array;
  bodyHash: string;
  idempotencyKey: string;
}

function read(headers: Headers, name: string): string {
  return headers.get(name) ?? "";
}

function parseHeaders(headers: Headers): Omit<
  SigningInput,
  "method" | "path" | "rawQuery" | "body"
> & {
  signature: string;
} {
  const keyId = read(headers, "x-thesis-key-id");
  const timestamp = read(headers, "x-thesis-timestamp");
  const nonce = read(headers, "x-thesis-nonce");
  const actor = read(headers, "x-thesis-actor");
  const actorSlackId = read(headers, "x-thesis-actor-slack-id");
  const role = read(headers, "x-thesis-role");
  const pii = read(headers, "x-thesis-pii");
  const signature = read(headers, "x-thesis-signature");
  const actorValid =
    actor === "system" ||
    (actor === actor.toLowerCase() &&
      /^[^\s@]{1,128}@[^\s@]{1,255}$/.test(actor));
  const valid =
    /^[A-Za-z0-9_-]{1,32}$/.test(keyId) &&
    /^\d{1,12}$/.test(timestamp) &&
    /^[A-Za-z0-9_-]{16,64}$/.test(nonce) &&
    actorValid &&
    /^[A-Za-z0-9]{0,32}$/.test(actorSlackId) &&
    (adminRoles as readonly string[]).includes(role) &&
    (pii === "0" || pii === "1") &&
    /^v1=[0-9a-f]{64}$/.test(signature);
  if (!valid) throw unauthorized();
  return {
    keyId,
    timestamp,
    nonce,
    actor,
    actorSlackId,
    role: role as AdminRole,
    pii: pii === "1",
    idempotencyKey: read(headers, "idempotency-key"),
    signature,
  };
}

async function readRawBody(request: Request): Promise<Uint8Array> {
  try {
    return await readBodyWithLimit(request, maxBodyBytes);
  } catch (error) {
    if (error instanceof BodyTooLargeError)
      throw invalid("The request body is too large.", "body");
    throw error;
  }
}

export function isAdminApiEnabled(
  env = process.env.THESIS_ADMIN_SECRETS,
): boolean {
  return parseSecrets(env).size > 0;
}

// checks run in the order signing.md lists them; the caller handles the disabled 404 first
export async function verifySignedRequest(
  request: Request,
  nowSeconds = Math.floor(Date.now() / 1000),
  secretsEnv = process.env.THESIS_ADMIN_SECRETS,
): Promise<VerifiedRequest> {
  const parsed = parseHeaders(request.headers);
  // an unknown key id runs the full signature path against a random per-process secret
  // so it answers and costs the same as a wrong signature, and is refused even if it matched
  const knownSecret = parseSecrets(secretsEnv).get(parsed.keyId);
  const secret = knownSecret ?? unknownKeySecret;
  if (
    Math.abs(nowSeconds - Number(parsed.timestamp)) > timestampToleranceSeconds
  ) {
    throw new ApiError(
      "stale_timestamp",
      "The request timestamp is outside the allowed window.",
    );
  }

  const url = new URL(request.url);
  const body = await readRawBody(request);
  const input: SigningInput = {
    ...parsed,
    method: request.method,
    path: url.pathname,
    rawQuery: url.search.replace(/^\?/, ""),
    body,
  };
  const matches = signaturesMatch(signRequest(secret, input), parsed.signature);
  if (!matches || knownSecret === undefined) {
    throw new ApiError(
      "bad_signature",
      "The request signature does not match.",
    );
  }
  await claimNonce(parsed.keyId, parsed.nonce);
  if (parsed.pii && parsed.role !== "superadmin") {
    throw forbidden("Personal data is only available to superadmins.");
  }

  return {
    claims: {
      keyId: parsed.keyId,
      actor: parsed.actor,
      actorSlackId: parsed.actorSlackId,
      role: parsed.role,
      pii: parsed.pii,
    },
    path: input.path,
    rawQuery: input.rawQuery,
    method: request.method,
    body,
    bodyHash: hashBody(body),
    idempotencyKey: parsed.idempotencyKey,
  };
}
