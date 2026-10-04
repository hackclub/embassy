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

/**
 * Cached per process. `importKey` is not free, and every `encryptPII` call
 * previously re-imported the same AES key from the environment — five times for
 * a single recipient address submission. A rejected promise is not cached, so a
 * misconfigured key still raises on every call rather than sticking.
 */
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

/**
 * Envelope version tag.
 *
 * The original format was a bare `<iv>:<ciphertext>` pair, which makes
 * ciphertext and legacy plaintext indistinguishable by shape alone -- so
 * `decryptPII` had to guess, and returned the input verbatim whenever it did not
 * look like an envelope. That silently downgraded to cleartext on key rotation,
 * on corruption, or on any value written before encryption existed, and nothing
 * counted or reported the affected rows. Versioning the envelope makes the three
 * cases distinguishable and each one observable.
 */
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

/**
 * Decrypt a PII envelope. Three shapes are handled:
 *
 *  - `v1:<iv>:<ct>`  current, always AES-GCM.
 *  - `<iv>:<ct>`     pre-versioning ciphertext. Decrypted, but reported once per
 *                    process so the backlog is discoverable and can be
 *                    re-written by a migration.
 *  - anything else   legacy plaintext from before encryption existed. Returned
 *                    as-is so an unmigrated row does not take a recipient's
 *                    address page down, but reported at error level every time,
 *                    because silently rendering stored cleartext is the exact
 *                    failure this versioning exists to expose.
 */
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

  // Not an envelope at all: pre-encryption plaintext, or corruption.
  if (!legacyPlaintextReads.has(ciphertext)) {
    legacyPlaintextReads.add(ciphertext);
    logger.error(
      { length: ciphertext.length },
      "pii_legacy_plaintext_read: value is not an encrypted envelope and was NOT decrypted; it is being used as stored. Migrate this row.",
    );
  }
  return ciphertext;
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
        // Previously this kept the raw value, which is the `iv:ciphertext`
        // base64 envelope — rendered straight to the recipient as their
        // address, city and postal code on key rotation or any corruption.
        // Null out instead so the UI shows the field as unavailable, and make
        // the failure visible.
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
  "dateOfBirth",
  "emergencyContact",
] as const;