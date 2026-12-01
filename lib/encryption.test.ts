import { describe, expect, it } from "bun:test";
import {
  decryptPII,
  decryptPIIFields,
  encryptIfPlaintext,
  encryptPII,
  isEncryptedEnvelope,
  USER_PII_FIELDS,
} from "./encryption";

const hasKey = Boolean(process.env.PII_ENCRYPTION_KEY);

describe.skipIf(!hasKey)("User PII encryption", () => {
  it("does not double-encrypt an already-encrypted value", async () => {
    const once = await encryptIfPlaintext("221B Baker Street");
    const twice = await encryptIfPlaintext(once);

    expect(once).not.toBe("221B Baker Street");
    expect(twice).toBe(once);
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

  it("refuses pre-encryption plaintext instead of using it as decrypted PII", async () => {
    expect(decryptPII("Somewhere")).rejects.toThrow();
  });

  it("nulls a field it cannot decrypt instead of returning the envelope", async () => {
    const corrupt = "v1:bm90LWFuLWl2:bm90LWNoaXBoZXRleHQ";
    const out = await decryptPIIFields(
      { firstName: "Ada", addressLine1: corrupt },
      ["firstName", "addressLine1"],
    );
    expect(out.firstName).toBeNull();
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
      phoneNumber: "+44 20 7946 0958",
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
    expect(isEncryptedEnvelope("Apt: 4B")).toBe(false);
    expect(isEncryptedEnvelope("Apt:4B")).toBe(false);
    expect(isEncryptedEnvelope("John:Doe")).toBe(false);
    expect(isEncryptedEnvelope("Hello, World: Part 2")).toBe(false);
  });

  it("still recognises a legacy unversioned envelope", () => {
    expect(isEncryptedEnvelope("aXY=:Y2lwaGVy")).toBe(true);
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
