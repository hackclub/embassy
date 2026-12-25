import { describe, expect, it, mock } from "bun:test";
import { NextRequest } from "next/server";

let session: { user: { discoverySource: string | null } } | null = null;
mock.module("@/auth", () => ({ auth: async () => session }));

const { proxy } = await import("@/proxy");

async function redirectParam(url: string, name: string): Promise<string | null> {
  const response = await proxy(new NextRequest(new URL(url, "http://localhost:3000")));
  return new URL(response.headers.get("location")!).searchParams.get(name);
}

describe("proxy redirects keep the page you came from", () => {
  it("keeps the query string through sign-in", async () => {
    session = null;
    expect(await redirectParam("/me/shop?region=EU", "callbackUrl")).toBe("/me/shop?region=EU");
  });

  it("keeps the query string through the welcome question", async () => {
    session = { user: { discoverySource: null } };
    expect(await redirectParam("/me/shop?region=EU", "next")).toBe("/me/shop?region=EU");
  });
});
