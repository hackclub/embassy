import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { AdminRole } from "./types";

export interface SigningInput {
  timestamp: string;
  nonce: string;
  method: string;
  path: string;
  rawQuery: string;
  keyId: string;
  actor: string;
  actorSlackId: string;
  role: AdminRole;
  pii: boolean;
  idempotencyKey: string;
  body: Uint8Array;
}

function encodeComponent(value: string): string {
  let out = "";
  for (const byte of new TextEncoder().encode(value)) {
    const char = String.fromCharCode(byte);
    out += /[A-Za-z0-9\-._~]/.test(char)
      ? char
      : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

function decodeComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function compareBytes(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function canonicalQuery(rawQuery: string): string {
  const pairs = rawQuery
    .replace(/^\?/, "")
    .split("&")
    .filter((part) => part !== "")
    .map((part): [string, string] => {
      const index = part.indexOf("=");
      const name = index === -1 ? part : part.slice(0, index);
      const value = index === -1 ? "" : part.slice(index + 1);
      return [
        encodeComponent(decodeComponent(name)),
        encodeComponent(decodeComponent(value)),
      ];
    });
  pairs.sort(
    (left, right) =>
      compareBytes(left[0], right[0]) || compareBytes(left[1], right[1]),
  );
  return pairs.map(([name, value]) => `${name}=${value}`).join("&");
}

export function hashBody(body: Uint8Array): string {
  return createHash("sha256").update(body).digest("hex");
}

export function signingMessage(input: SigningInput): string {
  return [
    "v1",
    input.timestamp,
    input.nonce,
    input.method.toUpperCase(),
    input.path,
    canonicalQuery(input.rawQuery),
    input.keyId,
    input.actor,
    input.actorSlackId,
    input.role,
    input.pii ? "1" : "0",
    input.idempotencyKey,
    hashBody(input.body),
  ].join("\n");
}

export function signRequest(secret: string, input: SigningInput): string {
  return (
    "v1=" +
    createHmac("sha256", secret).update(signingMessage(input)).digest("hex")
  );
}

export function signaturesMatch(expected: string, received: string): boolean {
  const expectedBytes = Buffer.from(expected);
  const receivedBytes = Buffer.from(received);
  return (
    expectedBytes.length === receivedBytes.length &&
    timingSafeEqual(expectedBytes, receivedBytes)
  );
}

export function parseSecrets(raw: string | undefined): Map<string, string> {
  const secrets = new Map<string, string>();
  for (const entry of (raw ?? "").split(",")) {
    const index = entry.indexOf(":");
    if (index < 1) continue;
    const keyId = entry.slice(0, index).trim();
    const secret = entry.slice(index + 1).trim();
    if (/^[A-Za-z0-9_-]{1,32}$/.test(keyId) && secret)
      secrets.set(keyId, secret);
  }
  return secrets;
}
