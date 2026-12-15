import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { randomBytes } from "node:crypto";

type AccountRow = {
  userId: string;
  lapseUserId: string | null;
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string | null;
  accessTokenExpiresAt: Date | null;
  scope: string | null;
  linkedAt: Date;
};

const accounts = new Map<string, AccountRow>();

mock.module("@/lib/prisma", () => ({
  prisma: {
    lapseAccount: {
      findFirst: async ({
        where,
      }: {
        where: { lapseUserId: string; NOT: { userId: string } };
      }) =>
        [...accounts.values()].find(
          (row) =>
            row.lapseUserId === where.lapseUserId &&
            row.userId !== where.NOT.userId,
        ) ?? null,
      findUnique: async ({ where }: { where: { userId: string } }) =>
        accounts.get(where.userId) ?? null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId: string };
        create: AccountRow;
        update: Partial<AccountRow>;
      }) => {
        const existing = accounts.get(where.userId);
        accounts.set(
          where.userId,
          existing
            ? { ...existing, ...update }
            : { ...create, linkedAt: new Date() },
        );
      },
      update: async ({
        where,
        data,
      }: {
        where: { userId: string };
        data: Partial<AccountRow>;
      }) => {
        accounts.set(where.userId, { ...accounts.get(where.userId)!, ...data });
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        const had = accounts.delete(where.userId);
        return { count: had ? 1 : 0 };
      },
    },
  },
}));
mock.module("@/lib/hackatime", () => ({ logLinkEvent: async () => {} }));

process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.AUTH_URL = "https://embassy.hackclub.com";

const lapse = await import("./lapse");
const { decryptPII } = await import("./encryption");

const realFetch = globalThis.fetch;
const requests: { url: string; init?: RequestInit }[] = [];
let respond: (url: string, init?: RequestInit) => Response = () =>
  new Response("{}", { status: 404 });

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  accounts.clear();
  requests.length = 0;
  process.env.AUTH_LAPSE_CLIENT_ID = "client";
  process.env.AUTH_LAPSE_CLIENT_SECRET = "secret";
  delete process.env.LAPSE_API_URL;
  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url = String(input instanceof Request ? input.url : input);
    requests.push({ url, init });
    return respond(url, init);
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const goodState = "a".repeat(64);
const goodVerifier = lapse.newCodeVerifier();

function callbackInput(
  overrides: Partial<Parameters<typeof lapse.completeLapseLink>[0]> = {},
) {
  return {
    userId: "user1",
    code: "code1",
    providerError: false,
    state: goodState,
    boundCookie: lapse.bindLapseState("user1", goodState),
    verifier: goodVerifier,
    ...overrides,
  };
}

function lapseServer(
  overrides: { token?: () => Response; me?: () => Response } = {},
) {
  respond = (url) => {
    if (url.endsWith("/api/auth/token")) {
      return (
        overrides.token?.() ??
        json({
          access_token: "access1",
          refresh_token: "refresh1",
          expires_in: 3600,
          scope: "timelapse:read user:read",
        })
      );
    }
    if (url.endsWith("/api/user/myself")) {
      return (
        overrides.me?.() ??
        json({ ok: true, data: { user: { id: "lapseUser1" } } })
      );
    }
    return new Response("{}", { status: 404 });
  };
}

describe("feature flag", () => {
  it("is off when the id or secret is blank", () => {
    process.env.AUTH_LAPSE_CLIENT_ID = "";
    expect(lapse.isLapseConfigured()).toBe(false);
    process.env.AUTH_LAPSE_CLIENT_ID = "client";
    process.env.AUTH_LAPSE_CLIENT_SECRET = "  ";
    expect(lapse.isLapseConfigured()).toBe(false);
    process.env.AUTH_LAPSE_CLIENT_SECRET = "secret";
    expect(lapse.isLapseConfigured()).toBe(true);
  });

  it("refuses to link without calling Lapse", async () => {
    process.env.AUTH_LAPSE_CLIENT_ID = "";
    expect(await lapse.completeLapseLink(callbackInput())).toBe("unconfigured");
    expect(requests).toHaveLength(0);
  });
});

describe("authorize url, state and pkce", () => {
  it("asks for only the read scopes with a pkce challenge on the registered redirect", () => {
    const challenge = lapse.codeChallengeFor(goodVerifier);
    const url = new URL(lapse.buildLapseAuthorizeUrl(goodState, challenge));
    expect(`${url.origin}${url.pathname}`).toBe(
      "https://api.lapse.hackclub.com/api/auth/authorize",
    );
    expect(url.searchParams.get("scope")).toBe("timelapse:read user:read");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://embassy.hackclub.com/api/lapse/callback",
    );
    expect(url.searchParams.get("code_challenge")).toBe(challenge);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe(goodState);
    expect(url.searchParams.get("client_id")).toBe("client");
  });

  it("matches the rfc 7636 challenge example", () => {
    expect(
      lapse.codeChallengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    ).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("generates fresh states and verifiers", () => {
    expect(lapse.newLapseState()).toMatch(/^[0-9a-f]{64}$/);
    expect(lapse.newLapseState()).not.toBe(lapse.newLapseState());
    expect(lapse.newCodeVerifier()).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
  });

  it("reads back a bound state and rejects malformed ones", () => {
    expect(
      lapse.readLapseBoundState(lapse.bindLapseState("user1", goodState)),
    ).toEqual({
      userId: "user1",
      state: goodState,
    });
    expect(lapse.readLapseBoundState("user1.short")).toBeNull();
    expect(lapse.readLapseBoundState(`a.b.${goodState}`)).toBeNull();
    expect(lapse.readLapseBoundState(undefined)).toBeNull();
  });
});

describe("callback", () => {
  it("rejects a state that does not match the cookie", async () => {
    expect(
      await lapse.completeLapseLink(callbackInput({ state: "b".repeat(64) })),
    ).toBe("state_mismatch");
    expect(requests).toHaveLength(0);
  });

  it("rejects a state bound to another user", async () => {
    const input = callbackInput({
      boundCookie: lapse.bindLapseState("user2", goodState),
    });
    expect(await lapse.completeLapseLink(input)).toBe("state_mismatch");
  });

  it("rejects a missing or malformed verifier", async () => {
    expect(
      await lapse.completeLapseLink(callbackInput({ verifier: undefined })),
    ).toBe("state_mismatch");
    expect(
      await lapse.completeLapseLink(callbackInput({ verifier: "short" })),
    ).toBe("state_mismatch");
  });

  it("reports a denied consent", async () => {
    expect(
      await lapse.completeLapseLink(
        callbackInput({ providerError: true, code: null }),
      ),
    ).toBe("denied");
    expect(requests).toHaveLength(0);
  });

  it("reports a rejected code exchange and an unreachable Lapse as token errors", async () => {
    lapseServer({ token: () => json({ error: "invalid_grant" }, 400) });
    expect(await lapse.completeLapseLink(callbackInput())).toBe("token_error");
    lapseServer({ token: () => new Response("", { status: 502 }) });
    expect(await lapse.completeLapseLink(callbackInput())).toBe("token_error");
    expect(accounts.size).toBe(0);
  });

  it("reports a token error when the profile cannot be read", async () => {
    lapseServer({ me: () => json({ ok: true, data: { user: null } }) });
    expect(await lapse.completeLapseLink(callbackInput())).toBe("token_error");
  });

  it("refuses a Lapse account already linked to someone else", async () => {
    accounts.set("user2", {
      userId: "user2",
      lapseUserId: "lapseUser1",
      accessTokenEncrypted: "x",
      refreshTokenEncrypted: null,
      accessTokenExpiresAt: null,
      scope: null,
      linkedAt: new Date(),
    });
    lapseServer();
    expect(await lapse.completeLapseLink(callbackInput())).toBe(
      "already_linked",
    );
  });

  it("sends the verifier and stores tokens encrypted", async () => {
    lapseServer();
    expect(await lapse.completeLapseLink(callbackInput())).toBe("linked");
    const exchange = requests.find((entry) =>
      entry.url.endsWith("/api/auth/token"),
    );
    const form = new URLSearchParams(String(exchange?.init?.body));
    expect(form.get("code_verifier")).toBe(goodVerifier);
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("redirect_uri")).toBe(
      "https://embassy.hackclub.com/api/lapse/callback",
    );

    const row = accounts.get("user1")!;
    expect(row.lapseUserId).toBe("lapseUser1");
    expect(row.accessTokenEncrypted).not.toContain("access1");
    expect(await decryptPII(row.accessTokenEncrypted)).toBe("access1");
    expect(await decryptPII(row.refreshTokenEncrypted!)).toBe("refresh1");
    expect((await lapse.getLinkedLapse("user1"))?.lapseUserId).toBe(
      "lapseUser1",
    );
  });
});

describe("timelapses", () => {
  async function linked(expiresAt: Date | null = null) {
    const { encryptPII } = await import("./encryption");
    accounts.set("user1", {
      userId: "user1",
      lapseUserId: "lapseUser1",
      accessTokenEncrypted: await encryptPII("access1"),
      refreshTokenEncrypted: await encryptPII("refresh1"),
      accessTokenExpiresAt: expiresAt,
      scope: null,
      linkedAt: new Date(),
    });
  }

  it("is not linked without an account", async () => {
    expect(await lapse.listOwnTimelapses("user1")).toEqual({
      kind: "notLinked",
    });
  });

  it("lists every page and skips failed ones", async () => {
    await linked();
    respond = (url) => {
      const cursor = new URL(url).searchParams.get("cursor");
      if (!cursor) {
        return json({
          ok: true,
          data: {
            timelapses: [
              {
                id: "t1",
                name: "first",
                duration: 600.4,
                visibility: "UNLISTED",
              },
              {
                id: "t2",
                name: "broken",
                duration: 10,
                visibility: "FAILED_PROCESSING",
              },
            ],
            nextCursor: "t2",
          },
        });
      }
      return json({
        ok: true,
        data: {
          timelapses: [
            { id: "t3", name: "third", duration: 90, visibility: "PUBLIC" },
          ],
          nextCursor: null,
        },
      });
    };
    expect(await lapse.listOwnTimelapses("user1")).toEqual({
      kind: "ok",
      timelapses: [
        { id: "t1", name: "first", durationSeconds: 600 },
        { id: "t3", name: "third", durationSeconds: 90 },
      ],
    });
    expect(requests[0]?.init?.headers).toMatchObject({
      Authorization: "Bearer access1",
    });
  });

  it("refreshes an expired token and keeps the new one encrypted", async () => {
    await linked(new Date(Date.now() - 1000));
    respond = (url) => {
      if (url.endsWith("/api/auth/token")) {
        return json({
          access_token: "access2",
          refresh_token: "refresh2",
          expires_in: 3600,
        });
      }
      return json({ ok: true, data: { timelapses: [], nextCursor: null } });
    };
    expect(await lapse.listOwnTimelapses("user1")).toEqual({
      kind: "ok",
      timelapses: [],
    });
    const list = requests.find((entry) =>
      entry.url.includes("myPublishedTimelapses"),
    );
    expect(list?.init?.headers).toMatchObject({
      Authorization: "Bearer access2",
    });
    expect(await decryptPII(accounts.get("user1")!.accessTokenEncrypted)).toBe(
      "access2",
    );
  });

  it("drops the link when the refresh is rejected", async () => {
    await linked(new Date(Date.now() - 1000));
    respond = () => json({ error: "invalid_grant" }, 400);
    expect(await lapse.listOwnTimelapses("user1")).toEqual({ kind: "expired" });
    expect(accounts.has("user1")).toBe(false);
  });

  it("keeps the link when the refresh is throttled, errors or fails", async () => {
    for (const status of [429, 500, 503]) {
      await linked(new Date(Date.now() - 1000));
      respond = () => new Response("", { status });
      expect(await lapse.listOwnTimelapses("user1")).toEqual({
        kind: "unavailable",
      });
      expect(accounts.has("user1")).toBe(true);
    }
    await linked(new Date(Date.now() - 1000));
    respond = () => {
      throw new Error("network down");
    };
    expect(await lapse.listOwnTimelapses("user1")).toEqual({
      kind: "unavailable",
    });
    expect(accounts.has("user1")).toBe(true);
  });

  it("drops the link on a 401 refresh rejection", async () => {
    await linked(new Date(Date.now() - 1000));
    respond = () => json({ error: "invalid_grant" }, 401);
    expect(await lapse.listOwnTimelapses("user1")).toEqual({ kind: "expired" });
    expect(accounts.has("user1")).toBe(false);
  });

  it("refreshes once for concurrent requests", async () => {
    await linked(new Date(Date.now() - 1000));
    respond = (url) => {
      if (url.endsWith("/api/auth/token"))
        return json({
          access_token: "access2",
          refresh_token: "refresh2",
          expires_in: 3600,
        });
      return json({ ok: true, data: { timelapses: [], nextCursor: null } });
    };
    const reads = await Promise.all([
      lapse.listOwnTimelapses("user1"),
      lapse.listOwnTimelapses("user1"),
      lapse.listOwnTimelapses("user1"),
    ]);
    expect(reads.every((read) => read.kind === "ok")).toBe(true);
    expect(
      requests.filter((entry) => entry.url.endsWith("/api/auth/token")),
    ).toHaveLength(1);
  });

  it("reports unavailable when Lapse errors", async () => {
    await linked();
    respond = () => new Response("", { status: 500 });
    expect(await lapse.listOwnTimelapses("user1")).toEqual({
      kind: "unavailable",
    });
  });

  it("disconnect removes the link", async () => {
    await linked();
    await lapse.disconnectLapse("user1");
    expect(await lapse.getLinkedLapse("user1")).toBeNull();
  });
});
