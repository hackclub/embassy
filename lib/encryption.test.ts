import { describe, expect, it } from "bun:test";
import {
  decryptPII,
  decryptPIIFields,
  encryptIfPlaintext,
  encryptPII,
  isEncryptedEnvelope,
  USER_PII_FIELDS,
} from "./encryption";

// Needs a real key. Encryption has been live for PassportRecipient and Hackatime
// tokens, so the environment is expected to have one; if it does not, say so
// rather than passing silently.
const hasKey = Boolean(process.env.PII_ENCRYPTION_KEY);

describe.skipIf(!hasKey)("User PII encryption", () => {
  // The whole reason encryptIfPlaintext exists. Auth.js `updateUser` takes a
  // partial user, and a partial update that echoes a field back would otherwise
  // re-encrypt an already-encrypted value into a nested `v1:v1:...` blob that
  // decrypts to garbage on the next read.
  it("does not double-encrypt an already-encrypted value", async () => {
    const once = await encryptIfPlaintext("221B Baker Street");
    const twice = await encryptIfPlaintext(once);

    expect(once).not.toBe("221B Baker Street");
    expect(twice).toBe(once);
    // The property that matters: still readable, and equal to the original.
    expect(await decryptPII(twice!)).toBe("221B Baker Street");
  });

  it("encrypts a plaintext value", async () => {
    const enc = await encryptIfPlaintext("London");
    expect(enc).not.toBe("London");
    expect(enc).toMatch(/^v1:/);
    expect(await decryptPII(enc!)).toBe("London");
  });

  it("passes null and empty through untouched", async () => {
    expect(await encryptIfPlaintext(null)).toBeNull();
    expect(await encryptIfPlaintext(undefined)).toBeNull();
    expect(await encryptIfPlaintext("")).toBe("");
  });

  // Mixed data is the expected state during rollout: existing rows stay
  // plaintext until migrated, new rows are envelopes. A reader that breaks on one
  // of the two strands would be worse than not encrypting at all.
  it("reads pre-encryption plaintext back unchanged", async () => {
    expect(await decryptPII("Somewhere")).toBe("Somewhere");
  });

  // The fine-risk case. If a decrypt fails silently and the envelope is treated
  // as the value, Unified receives `v1:iv:ct` as somebody's home address, which
  // is worse than a refusal because it looks real.
  it("nulls a field it cannot decrypt instead of returning the envelope", async () => {
    const corrupt = "v1:bm90LWFuLWl2:bm90LWNoaXBoZXRleHQ";
    const out = await decryptPIIFields(
      { firstName: "Ada", addressLine1: corrupt },
      ["firstName", "addressLine1"],
    );
    expect(out.firstName).toBe("Ada");
    expect(out.addressLine1).toBeNull();
  });

  it("round-trips every field in USER_PII_FIELDS", async () => {
    const plain = {
      firstName: "Ada",
      lastName: "Lovelace",
      addressLine1: "12 Analytical Way",
      addressLine2: "Flat 2",
      addressCity: "London",
      addressState: "Greater London",
      addressPostal: "EC1A 1BB",
      addressCountry: "United Kingdom",
    };
    const encrypted: Record<string, string> = {};
    for (const f of USER_PII_FIELDS) {
      encrypted[f] = (await encryptPII(plain[f] as string)) as string;
    }
    const back = await decryptPIIFields(encrypted, USER_PII_FIELDS);
    for (const f of USER_PII_FIELDS) {
      expect(back[f]).toBe(plain[f]);
    }
  });

  // `birthdate` is DateTime in the schema and consumed as a Date by the age
  // gate, so it is excluded on purpose rather than by oversight.
  it("does not claim birthdate, which is still a Date column", () => {
    expect(USER_PII_FIELDS as readonly string[]).not.toContain("birthdate");
  });
});

describe("isEncryptedEnvelope", () => {
  it("recognises a versioned envelope", () => {
    expect(isEncryptedEnvelope("v1:aXY=:Y2lwaGVy")).toBe(true);
  });

  it("treats plain prose as plaintext", () => {
    expect(isEncryptedEnvelope("Ada")).toBe(false);
    expect(isEncryptedEnvelope("221B Baker Street")).toBe(false);
    // A colon in a real value must not read as an envelope.
    expect(isEncryptedEnvelope("Apt: 4B")).toBe(false);
  });

  it("rejects a versioned prefix with the wrong number of parts", () => {
    expect(isEncryptedEnvelope("v1:onlyonepart")).toBe(false);
  });

  it("is false for null, undefined and empty", () => {
    expect(isEncryptedEnvelope(null)).toBe(false);
    expect(isEncryptedEnvelope(undefined)).toBe(false);
    expect(isEncryptedEnvelope("")).toBe(false);
  });
});
