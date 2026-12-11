import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { userIdFromShareCode, wrappedShareCode } from "./shareCode";

const originalSecret = process.env.AUTH_SECRET;

beforeEach(() => {
  process.env.AUTH_SECRET = "test-secret";
});

afterEach(() => {
  if (originalSecret === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = originalSecret;
});

describe("wrapped share codes", () => {
  it("round-trips a user id", () => {
    const code = wrappedShareCode("cmuser123");
    expect(code).not.toBeNull();
    expect(userIdFromShareCode(code ?? "")).toBe("cmuser123");
  });

  it("is stable for the same user", () => {
    expect(wrappedShareCode("cmuser123")).toBe(wrappedShareCode("cmuser123"));
  });

  it("rejects a tampered signature", () => {
    const code = wrappedShareCode("cmuser123") ?? "";
    const [encoded, signature = ""] = code.split(".");
    const flipped = `${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;
    expect(userIdFromShareCode(`${encoded}.${flipped}`)).toBeNull();
  });

  it("rejects another user's id with a valid signature", () => {
    const signature = (wrappedShareCode("cmuser123") ?? "").split(".")[1];
    const otherUser = Buffer.from("cmuser456").toString("base64url");
    expect(userIdFromShareCode(`${otherUser}.${signature}`)).toBeNull();
  });

  it("rejects codes signed with a different secret", () => {
    const code = wrappedShareCode("cmuser123") ?? "";
    process.env.AUTH_SECRET = "rotated-secret";
    expect(userIdFromShareCode(code)).toBeNull();
  });

  it("rejects malformed codes", () => {
    for (const code of ["", "demo", "abc.", ".abc", "a.b.c", "!!!.abc"]) {
      expect(userIdFromShareCode(code)).toBeNull();
    }
  });

  it("disables sharing without a secret", () => {
    const code = wrappedShareCode("cmuser123") ?? "";
    process.env.AUTH_SECRET = "";
    expect(wrappedShareCode("cmuser123")).toBeNull();
    expect(userIdFromShareCode(code)).toBeNull();
  });
});
