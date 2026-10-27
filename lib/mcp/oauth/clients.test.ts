import { describe, expect, test } from "bun:test";
import { registerClient, type ClientStore } from "./clients";

function fakeStore(): ClientStore & {
  data: {
    clientId: string;
    name: string;
    redirectUris: string[];
  } | null;
} {
  const store: ClientStore & {
    data: {
      clientId: string;
      name: string;
      redirectUris: string[];
    } | null;
  } = {
    data: null,
    async createClient(data) {
      store.data = data;
      return {
        ...data,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      };
    },
  };
  return store;
}

describe("OAuth client registration", () => {
  test("registers a public client", async () => {
    const store = fakeStore();
    const response = await registerClient(
      {
        client_name: "Claude Code",
        redirect_uris: ["https://example.com/callback"],
      },
      store,
    );

    expect(response.client_id.startsWith("mcp_client_")).toBe(true);
    expect(response.client_name).toBe("Claude Code");
    expect(response.token_endpoint_auth_method).toBe("none");
    expect(response.grant_types).toEqual([
      "authorization_code",
      "refresh_token",
    ]);
    expect(response.response_types).toEqual(["code"]);
    expect(response.scope).toBe("admin:read admin:write");
    expect(store.data?.redirectUris).toEqual(["https://example.com/callback"]);
  });

  test("accepts loopback HTTP and custom app schemes", async () => {
    const store = fakeStore();
    const response = await registerClient(
      {
        redirect_uris: [
          "http://localhost:3118/callback",
          "http://127.0.0.1:3118/callback",
          "cursor://oauth/callback",
        ],
      },
      store,
    );
    expect(response.redirect_uris).toHaveLength(3);
  });

  test("deduplicates redirect URIs", async () => {
    const store = fakeStore();
    const response = await registerClient(
      { redirect_uris: ["https://example.com/cb", "https://example.com/cb"] },
      store,
    );
    expect(response.redirect_uris).toEqual(["https://example.com/cb"]);
  });

  test("falls back to a default client name", async () => {
    const store = fakeStore();
    const response = await registerClient(
      { redirect_uris: ["https://example.com/cb"] },
      store,
    );
    expect(response.client_name).toBe("MCP client");
  });

  test("rejects unsafe redirect URIs", async () => {
    for (const redirectUri of [
      "http://example.com/cb",
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///tmp/cb",
      "https://example.com/cb#fragment",
      "https://user:pass@example.com/cb",
      "",
    ]) {
      await expect(
        registerClient({ redirect_uris: [redirectUri] }, fakeStore()),
      ).rejects.toMatchObject({ code: "invalid_redirect_uri" });
    }
  });

  test("rejects missing or excessive redirect URIs", async () => {
    await expect(registerClient({}, fakeStore())).rejects.toMatchObject({
      code: "invalid_redirect_uri",
    });
    await expect(
      registerClient(
        {
          redirect_uris: Array.from(
            { length: 11 },
            (_, index) => `https://example.com/cb${index}`,
          ),
        },
        fakeStore(),
      ),
    ).rejects.toMatchObject({ code: "invalid_redirect_uri" });
  });

  test("rejects unsupported client metadata", async () => {
    await expect(
      registerClient(
        {
          redirect_uris: ["https://example.com/cb"],
          token_endpoint_auth_method: "client_secret_basic",
        },
        fakeStore(),
      ),
    ).rejects.toMatchObject({ code: "invalid_client_metadata" });

    await expect(
      registerClient(
        {
          redirect_uris: ["https://example.com/cb"],
          grant_types: ["password"],
        },
        fakeStore(),
      ),
    ).rejects.toMatchObject({ code: "invalid_client_metadata" });

    await expect(
      registerClient(
        {
          redirect_uris: ["https://example.com/cb"],
          response_types: ["token"],
        },
        fakeStore(),
      ),
    ).rejects.toMatchObject({ code: "invalid_client_metadata" });
  });

  test("rejects an overlong client name", async () => {
    await expect(
      registerClient(
        {
          redirect_uris: ["https://example.com/cb"],
          client_name: "a".repeat(101),
        },
        fakeStore(),
      ),
    ).rejects.toMatchObject({ code: "invalid_client_metadata" });
  });
});
