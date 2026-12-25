import { beforeEach, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const kept = new Map<string, string>();
let upstream: () => Response | null;
let fetches = 0;
let databaseDown = false;

mock.module("@/lib/redis", () => ({
  redis: {
    get: async (key: string) => kept.get(key) ?? null,
    set: async (key: string, value: string, ...options: unknown[]) => {
      if (options.includes("NX") && kept.has(key)) return null;
      kept.set(key, value);
      return "OK";
    },
    del: async (key: string) => (kept.delete(key) ? 1 : 0),
  },
}));
mock.module("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: async () => {
        if (databaseDown) throw new Error("database down");
        return { image: null, slackId: "U1" };
      },
    },
  },
}));
mock.module("@/lib/rate-limit", () => ({
  rateLimit: async () => ({ allowed: true }),
  RATE_LIMITS: { avatars: {} },
  createRateLimitResponse: () => new Response(null, { status: 429 }),
}));
const avatarModule = { ...(await import("@/lib/avatar")) };
mock.module("@/lib/avatar", () => ({
  ...avatarModule,
  fetchPublicImage: async () => {
    fetches += 1;
    return upstream();
  },
}));

const { GET } = await import("@/app/api/avatar/[userId]/[rev]/route");
const { dropKeptAvatar } = await import("./avatarCache");

const source = "https://cachet.dunkirk.sh/users/U1/r";
const key = avatarModule.avatarCacheKey("U1", source);
const picture = (text: string) => () =>
  new Response(text, { headers: { "content-type": "image/png" } });

function ask(headers: Record<string, string> = {}) {
  return GET(new Request("http://localhost/avatar", { headers }), {
    params: Promise.resolve({ userId: "U1", rev: "0123456789" }),
  });
}

function age(milliseconds: number) {
  const entry = JSON.parse(kept.get(key)!);
  kept.set(key, JSON.stringify({ ...entry, at: Date.now() - milliseconds }));
}

const twoHours = 2 * 60 * 60 * 1000;
const refreshed = () => Bun.sleep(5);

beforeEach(() => {
  kept.clear();
  fetches = 0;
  databaseDown = false;
  upstream = picture("old");
});

describe("the kept avatar", () => {
  test("a fresh copy is served without a fetch", async () => {
    await ask();
    upstream = picture("new");
    const response = await ask();
    expect(await response.text()).toBe("old");
    expect(response.headers.get("cache-control")).toBe("private, max-age=600");
    expect(fetches).toBe(1);
  });

  test("a stale copy is served at once and fetched again behind it", async () => {
    await ask();
    age(twoHours);
    upstream = picture("new");
    expect(await (await ask()).text()).toBe("old");
    await refreshed();
    expect(await (await ask()).text()).toBe("new");
    expect(fetches).toBe(2);
  });

  test("a copy from before fetch times were kept counts as stale", async () => {
    await ask();
    const entry = JSON.parse(kept.get(key)!);
    delete entry.at;
    kept.set(key, JSON.stringify(entry));
    upstream = picture("new");
    await ask();
    await refreshed();
    expect(await (await ask()).text()).toBe("new");
  });

  test("the old copy is served while the source is down, without hammering it", async () => {
    await ask();
    age(twoHours);
    const failures: (() => Response | null)[] = [
      () => null,
      () => new Response("no", { status: 500 }),
      () => {
        throw new Error("source down");
      },
    ];
    for (const failure of failures) {
      kept.delete(`${key}:retry`);
      upstream = failure;
      const response = await ask();
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("old");
      await refreshed();
    }
    expect(fetches).toBe(4);
    await ask();
    await refreshed();
    expect(fetches).toBe(4);
  });

  test("the same etag answers 304", async () => {
    const etag = (await ask()).headers.get("etag")!;
    const response = await ask({ "if-none-match": etag });
    expect(response.status).toBe(304);
    expect(await response.text()).toBe("");
  });

  test("signing in drops the copy", async () => {
    await ask();
    upstream = picture("new");
    await dropKeptAvatar("user1");
    expect(kept.has(key)).toBe(false);
    expect(await (await ask()).text()).toBe("new");
  });

  test("a failing drop never reaches the login", async () => {
    databaseDown = true;
    await expect(dropKeptAvatar("user1")).resolves.toBeUndefined();
  });

  test("auth.ts drops the copy on sign-in without waiting for it", () => {
    const authSource = readFileSync(join(import.meta.dir, "..", "auth.ts"), "utf8");
    expect(authSource).toContain("void dropKeptAvatar(user.id)");
  });

  test("the picture url changed so browsers ask again", () => {
    const url = avatarModule.avatarProxyUrl("U1", source);
    expect(url).not.toEndWith(avatarModule.avatarRevision(source));
    expect(url).toMatch(/^\/api\/avatar\/U1\/[a-f0-9]{10}$/);
  });
});
