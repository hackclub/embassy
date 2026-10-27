import { describe, expect, mock, test } from "bun:test";

mock.module("@/lib/prisma", () => ({ prisma: {} }));

const {
  generateMcpToken,
  isMcpTokenShaped,
  normaliseScopes,
  tokenPrefix,
  verifyMcpTokenHash,
} = await import("./tokens");

describe("generateMcpToken", () => {
  test("mints an mcp_ token with a lookup prefix and last-four display", async () => {
    const generated = await generateMcpToken();

    expect(generated.token.startsWith("mcp_")).toBe(true);
    expect(generated.token.length).toBe(68);
    expect(generated.prefix).toBe(generated.token.slice(0, 12));
    expect(generated.prefix.length).toBe(12);
    expect(generated.display).toBe(generated.token.slice(-4));
    expect(generated.display.length).toBe(4);
  });

  test("generates a different token every time", async () => {
    const first = await generateMcpToken();
    const second = await generateMcpToken();

    expect(first.token).not.toBe(second.token);
    expect(first.prefix).not.toBe(second.prefix);
  });

  test("the hash verifies its own token and rejects another", async () => {
    const generated = await generateMcpToken();
    const other = await generateMcpToken();

    expect(generated.hash).not.toBe(generated.token);
    expect(await verifyMcpTokenHash(generated.token, generated.hash)).toBe(true);
    expect(await verifyMcpTokenHash(other.token, generated.hash)).toBe(false);
    expect(await verifyMcpTokenHash("mcp_not-the-token", generated.hash)).toBe(false);
  });

  test("a malformed digest fails instead of throwing", async () => {
    const generated = await generateMcpToken();

    expect(await verifyMcpTokenHash(generated.token, "not-a-digest")).toBe(false);
  });
});

describe("isMcpTokenShaped", () => {
  test("accepts a generated token", async () => {
    const generated = await generateMcpToken();

    expect(isMcpTokenShaped(generated.token)).toBe(true);
  });

  test("rejects a bare prefix, a short string and a wrong length", async () => {
    const generated = await generateMcpToken();

    expect(isMcpTokenShaped("mcp_")).toBe(false);
    expect(isMcpTokenShaped("abc")).toBe(false);
    expect(isMcpTokenShaped(generated.token.slice(0, -1))).toBe(false);
    expect(isMcpTokenShaped(`${generated.token}0`)).toBe(false);
  });
});

describe("tokenPrefix", () => {
  test("returns the first twelve characters", async () => {
    const generated = await generateMcpToken();

    expect(tokenPrefix(generated.token)).toBe(generated.token.slice(0, 12));
  });
});

describe("normaliseScopes", () => {
  test("keeps known scopes in order and drops everything else", () => {
    expect(normaliseScopes(["admin:write", "admin:delete", "admin:read"])).toEqual([
      "admin:write",
      "admin:read",
    ]);
  });

  test("returns no scopes for an empty or fully unknown list", () => {
    expect(normaliseScopes([])).toEqual([]);
    expect(normaliseScopes(["shop:write", "ADMIN:READ"])).toEqual([]);
  });
});
