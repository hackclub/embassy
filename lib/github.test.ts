import { afterEach, describe, expect, test } from "bun:test";
import { findRepoFile, getRepoMeta } from "./github";

const realFetch = globalThis.fetch;
const repoUrl = "https://github.com/maker/lamp";

function respondWith(response: Response | Error) {
  globalThis.fetch = (async () => {
    if (response instanceof Error) throw response;
    return response;
  }) as unknown as typeof fetch;
}

function tree(paths: string[], truncated = false) {
  return Response.json({ tree: paths.map((path) => ({ path, type: "blob" })), truncated });
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("findRepoFile", () => {
  test("finds the file at the root or deep in the tree, ignoring case", async () => {
    respondWith(tree(["README.md", "docs/print/Zine.PDF"]));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("found");
    respondWith(tree(["ZINE.pdf"]));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("found");
  });

  test("does not match lookalike names or folders", async () => {
    respondWith(
      Response.json({
        tree: [
          { path: "my-zine.pdf", type: "blob" },
          { path: "zine.pdf.bak", type: "blob" },
          { path: "zine.pdf", type: "tree" },
        ],
      }),
    );
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("missing");
  });

  test("a truncated tree without a match cannot prove the file is missing", async () => {
    respondWith(tree(["a.txt"], true));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("inaccessible");
  });

  test("outages and rate limits are unavailable", async () => {
    respondWith(new Error("network down"));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("unavailable");
    respondWith(new Response("", { status: 503 }));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("unavailable");
    respondWith(new Response("", { status: 429 }));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("unavailable");
    respondWith(new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0" } }));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("unavailable");
  });

  test("private, missing or empty repos and bad urls are inaccessible", async () => {
    respondWith(new Response("", { status: 404 }));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("inaccessible");
    respondWith(new Response("", { status: 409 }));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("inaccessible");
    respondWith(new Response("", { status: 403 }));
    expect(await findRepoFile(repoUrl, "zine.pdf")).toBe("inaccessible");
    expect(await findRepoFile("https://example.test/maker/lamp", "zine.pdf")).toBe("inaccessible");
    expect(await findRepoFile(null, "zine.pdf")).toBe("inaccessible");
  });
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
      return tree(["zine.pdf"]);
    }) as unknown as typeof fetch;
    return seen;
  }

  test("sends a bearer header only when a token is set", async () => {
    const seen = captureHeaders();
    process.env.GITHUB_TOKEN = "";
    await findRepoFile(repoUrl, "zine.pdf");
    process.env.GITHUB_TOKEN = "abc123";
    await findRepoFile(repoUrl, "zine.pdf");
    expect(seen[0]?.authorization).toBeUndefined();
    expect(seen[1]?.authorization).toBe("Bearer abc123");
  });

  test("repo metadata lookups send it too", async () => {
    const seen = captureHeaders();
    process.env.GITHUB_TOKEN = "abc123";
    await getRepoMeta("https://github.com/token-test/meta");
    expect(seen[0]?.authorization).toBe("Bearer abc123");
  });
});
