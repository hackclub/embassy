import logger from "@/lib/logger";

function getEncryptionKeyBase64(): string {
  const key = process.env.PII_ENCRYPTION_KEY ?? "";
  if (!key) {
    throw new Error(
      "PII_ENCRYPTION_KEY is not set. Encrypting PII (Hackatime tokens, recipient details) needs a 16/24/32-byte AES-GCM key encoded as base64."
    );
  }
  return key;
}

let cachedKey: Promise<CryptoKey> | null = null;

function getCryptoKey(): Promise<CryptoKey> {
  if (!cachedKey) {
    const keyData = Buffer.from(getEncryptionKeyBase64(), "base64");
    if (![16, 24, 32].includes(keyData.length)) {
      throw new Error(
        `PII_ENCRYPTION_KEY must decode to 16, 24, or 32 bytes (got ${keyData.length}).`
      );
    }
    cachedKey = crypto.subtle
      .importKey("raw", keyData, { name: "AES-GCM" }, false, ["encrypt", "decrypt"])
      .catch((err) => {
        cachedKey = null;
        throw err;
      });
  }
  return cachedKey;
}

const ENVELOPE_VERSION = "v1";

const legacyPlaintextReads = new Set<string>();
const legacyEnvelopeReads = new Set<string>();

export async function encryptPII(plaintext: string): Promise<string> {
  if (!plaintext) return "";
  const encoder = new TextEncoder();
  const data = encoder.encode(plaintext);
  const key = await getCryptoKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return (
    ENVELOPE_VERSION +
    ":" +
    Buffer.from(iv).toString("base64") +
    ":" +
    Buffer.from(encrypted).toString("base64")
  );
}

export async function decryptPII(ciphertext: string): Promise<string> {
  if (!ciphertext) return "";
  const parts = ciphertext.split(":");

  if (parts.length === 3 && parts[0] === ENVELOPE_VERSION) {
    const iv = Buffer.from(parts[1] as string, "base64");
    const data = Buffer.from(parts[2] as string, "base64");
    const key = await getCryptoKey();
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
    return new TextDecoder().decode(decrypted);
  }

  if (parts.length === 2 && parts[0] && parts[1]) {
    if (!legacyEnvelopeReads.has(ciphertext)) {
      legacyEnvelopeReads.add(ciphertext);
      logger.warn(
        {},
        "pii_legacy_envelope_read: unversioned ciphertext found, re-encrypt to migrate",
      );
    }
    const iv = Buffer.from(parts[0] as string, "base64");
    const data = Buffer.from(parts[1] as string, "base64");
    const key = await getCryptoKey();
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
    return new TextDecoder().decode(decrypted);
  }

  if (!legacyPlaintextReads.has(ciphertext)) {
    legacyPlaintextReads.add(ciphertext);
    logger.error(
      { length: ciphertext.length },
      "pii_legacy_plaintext_read: value is not an encrypted envelope; refusing to use it as stored. Migrate this row.",
    );
  }
  throw new Error(
    "PII value is not an encrypted envelope; refusing to treat plaintext as decrypted PII.",
  );
}

export async function encryptPIIFields<T extends Record<string, unknown>>(
  obj: T,
  fields: readonly (keyof T)[]
): Promise<T> {
  const result = { ...obj } as Record<string, unknown>;
  for (const field of fields) {
    const value = result[field as string];
    if (typeof value === "string" && value) {
      result[field as string] = await encryptPII(value);
    }
  }
  return result as T;
}

export async function decryptPIIFields<T extends Record<string, unknown>>(
  obj: T,
  fields: readonly (keyof T)[]
): Promise<T> {
  const result = { ...obj } as Record<string, unknown>;
  for (const field of fields) {
    const value = result[field as string];
    if (typeof value === "string" && value) {
      try {
        result[field as string] = await decryptPII(value);
      } catch (err) {
        logger.error(
          { field: String(field), err: err instanceof Error ? err.message : String(err) },
          "pii_field_decrypt_failed",
        );
        result[field as string] = null;
      }
    }
  }
  return result as T;
}

export const PII_FIELDS = [
  "addressLine1",
  "addressLine2",
  "city",
  "stateProvince",
  "postalCode",
  "country",
  "emergencyContact",
] as const;

export const USER_PII_FIELDS = [
  "firstName",
  "lastName",
  "addressLine1",
  "addressLine2",
  "addressCity",
  "addressState",
  "addressPostal",
  "addressCountry",
  "phoneNumber",
] as const;

function isCanonicalBase64(value: string): boolean {
  if (value.length === 0 || value.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return false;
  return Buffer.from(value, "base64").toString("base64") === value;
}

export function isEncryptedEnvelope(value: string | null | undefined): boolean {
  if (!value) return false;
  // Plaintext like a name or address can itself contain a colon ("Apt:4B"), so
  // a split alone is not proof of an envelope; every part must be canonical
  // base64 of the sort our own encryption produces.
  if (value.startsWith(`${ENVELOPE_VERSION}:`)) {
    const parts = value.split(":");
    return (
      parts.length === 3 &&
      isCanonicalBase64(parts[1] ?? "") &&
      isCanonicalBase64(parts[2] ?? "")
    );
  }
  const parts = value.split(":");
  return (
    parts.length === 2 &&
    isCanonicalBase64(parts[0] ?? "") &&
    isCanonicalBase64(parts[1] ?? "")
  );
}

export async function encryptIfPlaintext(
  value: string | null | undefined,
): Promise<string | null> {
  if (!value) return value ?? null;
  if (isEncryptedEnvelope(value)) return value;
  return await encryptPII(value);
}