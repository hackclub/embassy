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

export async function encryptPII(plaintext: string): Promise<string> {
  if (!plaintext) return "";
  const encoder = new TextEncoder();
  const data = encoder.encode(plaintext);
  const key = await getCryptoKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return Buffer.from(iv).toString("base64") + ":" + Buffer.from(encrypted).toString("base64");
}

export async function decryptPII(ciphertext: string): Promise<string> {
  if (!ciphertext) return "";
  const [ivB64, dataB64] = ciphertext.split(":");
  // non-envelope values are legacy plaintext from before encryption
  if (!ivB64 || !dataB64) return ciphertext;
  const iv = Buffer.from(ivB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const key = await getCryptoKey();
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(decrypted);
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