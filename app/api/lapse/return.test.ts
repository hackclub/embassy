import { beforeEach, describe, expect, it, mock } from "bun:test";
import { NextRequest, type NextResponse } from "next/server";

let user: { id: string } | null = { id: "u1" };
let linkStatus = "linked";
let configured = true;
const disconnectLapse = mock(async () => {});

mock.module("@/lib/active-user", () => ({ getActiveUser: async () => user }));
mock.module("@/lib/base-url", () => ({
  getBaseUrl: () => "http://localhost:3000",
}));
mock.module("@/lib/hackatime", () => ({ logLinkRejection: async () => {} }));
mock.module("@/lib/rate-limit", () => ({
  rateLimit: async () => ({ allowed: true }),
  RATE_LIMITS: { auth: {} },
  createRateLimitResponse: () => new Response("slow down", { status: 429 }),
}));
mock.module("@/lib/same-origin", () => ({ isSameOrigin: () => true }));
mock.module("@/lib/lapse", () => ({
  bindLapseState: (userId: string, state: string) => `${userId}.${state}`,
  buildLapseAuthorizeUrl: () => new URL("https://lapse.test/auth/authorize"),
  codeChallengeFor: () => "challenge",
  completeLapseLink: async () => linkStatus,
  disconnectLapse,
  isLapseConfigured: () => configured,
  lapseStateCookieName: () => "lapse_state",
  lapseVerifierCookieName: () => "lapse_verifier",
  newCodeVerifier: () => "verifier",
  newLapseState: () => "state",
}));

const { safeLapseReturnPath } = await import("@/lib/lapse-return");
const authorize = await import("./authorize/route");
const callback = await import("./callback/route");
const disconnect = await import("./disconnect/route");

const journalPath = "/me/journal/cm0abcdefghijklmnopqrstuv";

beforeEach(() => {
  user = { id: "u1" };
  linkStatus = "linked";
  configured = true;
  disconnectLapse.mockClear();
});

describe("safeLapseReturnPath", () => {
  it("allows the project list and a journal page", () => {
    expect(safeLapseReturnPath("/me/projects")).toBe("/me/projects");
    expect(safeLapseReturnPath(journalPath)).toBe(journalPath);
  });

  it.each([
    "https://evil.test/me/projects",
    "//evil.test",
    "/\\evil.test",
    "/me/projects/../../admin",
    "/me/projects?x=1",
    "/me/projects/",
    "/me/journal/",
    "/me/journal/not-a-cuid",
    `${journalPath}/../x`,
    `${journalPath}?next=https://evil.test`,
    "/admin",
    "",
    null,
    undefined,
  ])("refuses %s", (value) => {
    expect(safeLapseReturnPath(value as string | null | undefined)).toBeNull();
  });
});

describe("authorize", () => {
  it("stores an allowed returnTo in a short-lived httpOnly cookie", async () => {
    const response = await authorize.GET(
      new NextRequest(
        `http://localhost:3000/api/lapse/authorize?returnTo=${encodeURIComponent(journalPath)}`,
      ),
    );
    const cookie = (response as NextResponse).cookies.get("lapse_return");
    expect(cookie?.value).toBe(journalPath);
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.maxAge).toBe(600);
  });

  it("drops an open-redirect returnTo", async () => {
    const response = await authorize.GET(
      new NextRequest(
        "http://localhost:3000/api/lapse/authorize?returnTo=https%3A%2F%2Fevil.test",
      ),
    );
    expect(
      (response as NextResponse).cookies.get("lapse_return"),
    ).toBeUndefined();
    expect(response.headers.get("location")).toBe(
      "https://lapse.test/auth/authorize",
    );
  });

  it("sends an unconfigured maker back to their page", async () => {
    configured = false;
    const response = await authorize.GET(
      new NextRequest(
        `http://localhost:3000/api/lapse/authorize?returnTo=${encodeURIComponent(journalPath)}`,
      ),
    );
    expect(response.headers.get("location")).toBe(
      `http://localhost:3000${journalPath}?lapse=unconfigured`,
    );
  });
});

describe("callback", () => {
  function callbackRequest(returnTo?: string) {
    return new NextRequest(
      "http://localhost:3000/api/lapse/callback?code=c&state=s",
      {
        headers: returnTo
          ? { cookie: `lapse_return=${encodeURIComponent(returnTo)}` }
          : {},
      },
    );
  }

  it("redirects to the stored journal page with the status", async () => {
    const response = await callback.GET(callbackRequest(journalPath));
    expect(response.headers.get("location")).toBe(
      `http://localhost:3000${journalPath}?lapse=linked`,
    );
    expect((response as NextResponse).cookies.get("lapse_return")?.value).toBe(
      "",
    );
  });

  it("clears the cookies with matching options and a zero max age", async () => {
    const response = await callback.GET(callbackRequest(journalPath));
    const header = response.headers.getSetCookie().join("\n");
    for (const name of ["lapse_state", "lapse_verifier", "lapse_return"])
      expect(header).toMatch(new RegExp(`${name}=;[^\\n]*Max-Age=0`));
    expect(header).toContain("Path=/");
    expect(header).toContain("HttpOnly");
    expect(header.toLowerCase()).toContain("samesite=lax");
  });

  it("defaults to the project list", async () => {
    linkStatus = "denied";
    const response = await callback.GET(callbackRequest());
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/me/projects?lapse=denied",
    );
  });

  it("refuses a tampered cookie value", async () => {
    const response = await callback.GET(callbackRequest("https://evil.test"));
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/me/projects?lapse=linked",
    );
  });
});

describe("disconnect", () => {
  function disconnectRequest(returnTo?: string) {
    const body = new FormData();
    if (returnTo) body.set("returnTo", returnTo);
    return new Request("http://localhost:3000/api/lapse/disconnect", {
      method: "POST",
      body,
    });
  }

  it("redirects back to the journal page", async () => {
    const response = await disconnect.POST(disconnectRequest(journalPath));
    expect(disconnectLapse).toHaveBeenCalledWith("u1");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      `http://localhost:3000${journalPath}?lapse=unlinked`,
    );
  });

  it("refuses an open-redirect returnTo", async () => {
    const response = await disconnect.POST(
      disconnectRequest("https://evil.test"),
    );
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/me/projects?lapse=unlinked",
    );
  });
});
