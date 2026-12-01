import { afterEach, describe, expect, test } from "bun:test";
import { getRepoMeta } from "./github";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("github token", () => {
  const realToken = process.env.GITHUB_TOKEN;
  afterEach(() => {
    if (realToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = realToken;
  });

  function captureHeaders() {
    const seen: Array<Record<string, string>> = [];
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      seen.push({ ...(init?.headers as Record<string, string>) });
      return Response.json({ html_url: "https://github.com/token-test/repo" });
    }) as unknown as typeof fetch;
    return seen;
  }

  test("sends a bearer header only when a token is set", async () => {
    const seen = captureHeaders();
    process.env.GITHUB_TOKEN = "";
    await getRepoMeta("https://github.com/token-test/without");
    process.env.GITHUB_TOKEN = "abc123";
    await getRepoMeta("https://github.com/token-test/with");
    expect(seen[0]?.authorization).toBeUndefined();
    expect(seen[1]?.authorization).toBe("Bearer abc123");
  });
});
