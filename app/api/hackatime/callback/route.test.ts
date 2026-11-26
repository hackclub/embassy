import { beforeEach, describe, expect, it, mock } from "bun:test";
import { NextRequest } from "next/server";

const sessionUser = { id: "user1", email: null as string | null };
const storedUser = { email: null as string | null };
const hackatimeEmails = { list: [] as string[] };
const linkUser = mock(async () => undefined);
const logLinkRejection = mock(async () => undefined);

mock.module("@/lib/org", () => ({ getCurrentUser: async () => sessionUser }));
mock.module("@/lib/prisma", () => ({
  prisma: { user: { findUnique: async () => storedUser } }
}));
mock.module("@/lib/rate-limit", () => ({
  rateLimit: async () => ({ allowed: true }),
  RATE_LIMITS: { auth: {} },
  createRateLimitResponse: () => new Response(null, { status: 429 })
}));
mock.module("@/lib/hackatime", () => ({
  exchangeCodeForToken: async () => ({ access_token: "token" }),
  fetchMe: async () => ({ id: 42, emails: hackatimeEmails.list }),
  getBaseUrl: () => "http://localhost",
  HackatimeAlreadyLinkedException: class extends Error {},
  linkUser,
  logLinkRejection,
  readBoundState: () => ({ state: "state1", userId: "user1" }),
  stateCookieName: () => "hackatimeState"
}));

const { GET } = await import("./route");

const callback = async () => {
  const request = new NextRequest(
    "http://localhost/api/hackatime/callback?code=code1&state=state1",
    { headers: { cookie: "hackatimeState=bound" } }
  );
  const response = await GET(request);
  return new URL(response.headers.get("location") ?? "").searchParams.get("hackatime");
};

beforeEach(() => {
  linkUser.mockClear();
  sessionUser.email = null;
  storedUser.email = null;
  hackatimeEmails.list = [];
});

describe("hackatime callback email check", () => {
  it("links when the stored email matches even though the session email is stale", async () => {
    sessionUser.email = "old@example.com";
    storedUser.email = "  New@Example.com";
    hackatimeEmails.list = ["other@example.com", "new@example.com"];
    expect(await callback()).toBe("linked");
    expect(linkUser).toHaveBeenCalledTimes(1);
  });

  it("rejects when no hackatime email matches the stored email", async () => {
    sessionUser.email = "new@example.com";
    storedUser.email = "old@example.com";
    hackatimeEmails.list = ["new@example.com"];
    expect(await callback()).toBe("email_mismatch");
    expect(linkUser).not.toHaveBeenCalled();
  });

  it("rejects when the account has no email", async () => {
    hackatimeEmails.list = ["new@example.com"];
    expect(await callback()).toBe("email_mismatch");
  });
});
