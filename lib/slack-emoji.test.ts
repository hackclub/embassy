import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { resolveSlackEmoji } from "@/lib/slack-emoji";

type FetchCall = { url: string; init: RequestInit };

let originalFetch: typeof fetch;

beforeEach(() => {
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(
  respond: (call: FetchCall) => Response | Promise<Response>,
): FetchCall[] {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return calls;
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    headers: { "content-type": "application/json" },
  });
}

describe("resolveSlackEmoji", () => {
  it("resolves custom emoji, aliases, and standard shortcodes", async () => {
    const calls = stubFetch(() =>
      jsonResponse({
        ok: true,
        emoji: {
          uuh: "https://emoji.slack-edge.com/T1/uuh/hash.png",
          shipit: "alias:uuh",
          bounce: "alias:tada",
        },
      }),
    );

    const resolved = await resolveSlackEmoji(
      ["uuh", "shipit", "bounce", "tada", "unknown"],
      "token-details",
    );

    expect(resolved.uuh).toEqual({
      imageUrl: "https://emoji.slack-edge.com/T1/uuh/hash.png",
    });
    expect(resolved.shipit).toEqual({
      imageUrl: "https://emoji.slack-edge.com/T1/uuh/hash.png",
    });
    expect(resolved.bounce?.unicode).toBe("🎉");
    expect(resolved.tada?.unicode).toBe("🎉");
    expect(resolved.unknown).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://slack.com/api/emoji.list");
  });

  it("caches the custom emoji list per token", async () => {
    const calls = stubFetch(() =>
      jsonResponse({
        ok: true,
        emoji: { uuh: "https://emoji.slack-edge.com/T1/uuh/hash.png" },
      }),
    );

    await resolveSlackEmoji(["uuh"], "token-cache");
    await resolveSlackEmoji(["uuh"], "token-cache");

    expect(calls).toHaveLength(1);
  });

  it("answers from the old list while a new one loads", async () => {
    let hash = "old";
    const calls = stubFetch(() =>
      jsonResponse({ ok: true, emoji: { uuh: `https://emoji.slack-edge.com/T1/uuh/${hash}.png` } }),
    );
    const pictureOf = async () =>
      (await resolveSlackEmoji(["uuh"], "token-stale")).uuh?.imageUrl;
    try {
      expect(await pictureOf()).toContain("old");
      hash = "new";
      setSystemTime(new Date(Date.now() + 61 * 60 * 1000));
      expect(await pictureOf()).toContain("old");
      await Bun.sleep(5);
      expect(await pictureOf()).toContain("new");
      expect(calls).toHaveLength(2);
    } finally {
      setSystemTime();
    }
  });

  it("keeps standard emoji when Slack rejects the list request", async () => {
    stubFetch(() => jsonResponse({ ok: false, error: "missing_scope" }));

    const resolved = await resolveSlackEmoji(["tada", "uuh"], "token-scope");

    expect(resolved.tada?.unicode).toBe("🎉");
    expect(resolved.uuh).toBeUndefined();
  });

  it("ignores object prototype names", async () => {
    stubFetch(() => jsonResponse({ ok: true, emoji: {} }));

    const resolved = await resolveSlackEmoji(
      ["__proto__", "constructor"],
      "token-prototype",
    );

    expect(resolved).toEqual({});
  });

  it("does not follow an alias cycle forever", async () => {
    stubFetch(() =>
      jsonResponse({
        ok: true,
        emoji: {
          first: "alias:second",
          second: "alias:first",
        },
      }),
    );

    const resolved = await resolveSlackEmoji(["first"], "token-cycle");

    expect(resolved.first).toBeUndefined();
  });
});
