import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  AVATAR_MAX_REDIRECTS,
  MAX_UPSTREAM_BYTES,
  fetchPinnedImage,
  fetchPublicImage,
  isFetchableImageUrl,
  isPubliclyFetchableHost,
  isHttpUrl,
  avatarRevision,
  avatarProxyUrl,
  pinPublicHost,
  resolveAvatarSource,
  type ResolvedAddress,
  type ResolveHostAddresses,
} from "./avatar";

const MUST_NOT_DIAL = [
  "169.254.169.254",
  "localhost",
  "foo.localhost",
  "127.0.0.1",
  "10.0.0.1",
  "172.16.0.1",
  "192.168.1.1",
  "100.64.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
  "fd00::1",
  "fe80::1",
  "::ffff:127.0.0.1",
  "[::ffff:127.0.0.1]",
  "2130706433",
  "localhost:6379",
  "127.0.0.1:6379",
  "169.254.169.254:80",
  "[::1]:6379",
  "LOCALHOST",
  "localhost.",
  "0x7f.0.0.1",
  "127.1",
  "224.0.0.1",
  "255.255.255.255",
  "::",
  "[::]",
  "fc00::1",
  "ff02::1",
  "[0:0:0:0:0:ffff:a9fe:a9fe]",
];

const MUST_DIAL = [
  "avatars.slack-edge.com",
  "github.com",
  "cdn.example.com",
  "8.8.8.8",
  "images.example.co.uk",
  "172.32.0.1",
  "172.15.255.255",
  "100.63.255.255",
  "100.128.0.0",
  "223.255.255.255",
  "8.8.8.8:443",
  "localhost.example.com",
];

describe("isPubliclyFetchableHost: the cloud-metadata address", () => {
  test("refuses 169.254.169.254 by name", () => {
    expect(isPubliclyFetchableHost("169.254.169.254")).toBe(false);
  });

  test("refuses the whole link-local /16, not just the metadata IP", () => {
    expect(isPubliclyFetchableHost("169.254.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("169.254.255.255")).toBe(false);
  });

  test("refuses the metadata address reached through v4-mapped v6", () => {
    expect(isPubliclyFetchableHost("[::ffff:169.254.169.254]")).toBe(false);
    expect(isPubliclyFetchableHost("[0:0:0:0:0:ffff:a9fe:a9fe]")).toBe(false);
  });

  test("leaves the adjacent routable address alone", () => {
    expect(isPubliclyFetchableHost("169.253.169.254")).toBe(true);
    expect(isPubliclyFetchableHost("169.255.0.1")).toBe(true);
  });
});

describe("isPubliclyFetchableHost: RFC1918 and the off-by-one", () => {
  test("172.32.0.1 is PUBLIC and must pass", () => {
    expect(isPubliclyFetchableHost("172.32.0.1")).toBe(true);
  });

  test("walks the 172.16/12 boundary inclusive at both ends", () => {
    expect(isPubliclyFetchableHost("172.15.255.255")).toBe(true);
    expect(isPubliclyFetchableHost("172.16.0.0")).toBe(false);
    expect(isPubliclyFetchableHost("172.31.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("172.32.0.0")).toBe(true);
  });

  test("walks the 100.64/10 boundary inclusive at both ends", () => {
    expect(isPubliclyFetchableHost("100.63.255.255")).toBe(true);
    expect(isPubliclyFetchableHost("100.64.0.0")).toBe(false);
    expect(isPubliclyFetchableHost("100.127.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("100.128.0.0")).toBe(true);
  });

  test("blocks the whole 127/8 loopback, not just 127.0.0.1", () => {
    expect(isPubliclyFetchableHost("127.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("127.255.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("127.1.2.3")).toBe(false);
  });

  test("blocks 10/8 and 192.168/16 at their edges", () => {
    expect(isPubliclyFetchableHost("10.0.0.0")).toBe(false);
    expect(isPubliclyFetchableHost("10.255.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("9.255.255.255")).toBe(true);
    expect(isPubliclyFetchableHost("11.0.0.0")).toBe(true);
    expect(isPubliclyFetchableHost("192.168.0.0")).toBe(false);
    expect(isPubliclyFetchableHost("192.168.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("192.167.255.255")).toBe(true);
    expect(isPubliclyFetchableHost("192.169.0.0")).toBe(true);
  });
});

describe("isPubliclyFetchableHost: localhost", () => {
  test("refuses the bare name, case-insensitively", () => {
    expect(isPubliclyFetchableHost("localhost")).toBe(false);
    expect(isPubliclyFetchableHost("LOCALHOST")).toBe(false);
    expect(isPubliclyFetchableHost("LocalHost")).toBe(false);
  });

  test("refuses the fully-qualified spelling", () => {
    expect(isPubliclyFetchableHost("localhost.")).toBe(false);
  });

  test("refuses subdomains of localhost", () => {
    expect(isPubliclyFetchableHost("foo.localhost")).toBe(false);
    expect(isPubliclyFetchableHost("a.b.localhost")).toBe(false);
  });

  test("does not refuse an unrelated name that merely contains the word", () => {
    expect(isPubliclyFetchableHost("localhost.example.com")).toBe(true);
    expect(isPubliclyFetchableHost("mylocalhost")).toBe(true);
    expect(isPubliclyFetchableHost("not-localhost.example")).toBe(true);
  });
});

describe("isPubliclyFetchableHost: IPv6", () => {
  test("refuses ::1 and :: bare and bracketed", () => {
    expect(isPubliclyFetchableHost("::1")).toBe(false);
    expect(isPubliclyFetchableHost("[::1]")).toBe(false);
    expect(isPubliclyFetchableHost("::")).toBe(false);
    expect(isPubliclyFetchableHost("[::]")).toBe(false);
    expect(isPubliclyFetchableHost("0:0:0:0:0:0:0:1")).toBe(false);
  });

  test("refuses fc00::/7 and fe80::/10 at both ends of each", () => {
    expect(isPubliclyFetchableHost("fc00::1")).toBe(false);
    expect(isPubliclyFetchableHost("fdff::1")).toBe(false);
    expect(isPubliclyFetchableHost("fbff::1")).toBe(true);
    expect(isPubliclyFetchableHost("fe00::1")).toBe(true);
    expect(isPubliclyFetchableHost("fe80::1")).toBe(false);
    expect(isPubliclyFetchableHost("febf::1")).toBe(false);
    expect(isPubliclyFetchableHost("fec0::1")).toBe(true);
  });

  test("refuses IPv4-mapped forms in every spelling", () => {
    expect(isPubliclyFetchableHost("::ffff:127.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("[::ffff:127.0.0.1]")).toBe(false);
    expect(isPubliclyFetchableHost("::ffff:7f00:1")).toBe(false);
    expect(isPubliclyFetchableHost("0:0:0:0:0:ffff:7f00:1")).toBe(false);
    expect(isPubliclyFetchableHost("::ffff:10.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("::ffff:192.168.0.1")).toBe(false);
  });

  test("allows mapped forms that point at public space", () => {
    expect(isPubliclyFetchableHost("::ffff:8.8.8.8")).toBe(true);
    expect(isPubliclyFetchableHost("[::ffff:172.32.0.1]")).toBe(true);
  });

  test("allows real public v6", () => {
    expect(isPubliclyFetchableHost("2001:4860:4860::8888")).toBe(true);
    expect(isPubliclyFetchableHost("2606:4700:4700::1111")).toBe(true);
  });

  test("refuses v6 multicast", () => {
    expect(isPubliclyFetchableHost("ff02::1")).toBe(false);
  });
});

describe("isPubliclyFetchableHost: non-canonical IPv4 spellings", () => {
  test("refuses the decimal encoding of 127.0.0.1", () => {
    expect(isPubliclyFetchableHost("2130706433")).toBe(false);
    expect(new URL("http://2130706433/").hostname).toBe("127.0.0.1");
  });

  test("refuses the hex and octal encodings too", () => {
    expect(isPubliclyFetchableHost("0x7f.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("0177.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("127.1")).toBe(false);
  });

  test("refuses the decimal encoding of the metadata address", () => {
    expect(isPubliclyFetchableHost("2852039166")).toBe(false);
  });

  test("does not refuse a public address written as an integer", () => {
    expect(isPubliclyFetchableHost("134744072")).toBe(true);
  });
});

describe("isPubliclyFetchableHost: multicast and reserved v4", () => {
  test("refuses 224/4 multicast and everything above it", () => {
    expect(isPubliclyFetchableHost("224.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("239.255.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("240.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("255.255.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("223.255.255.255")).toBe(true);
  });

  test("refuses 0.0.0.0 and the rest of 0/8", () => {
    expect(isPubliclyFetchableHost("0.0.0.0")).toBe(false);
    expect(isPubliclyFetchableHost("0.1.2.3")).toBe(false);
  });
});

describe("isPubliclyFetchableHost: hosts with ports", () => {
  test("judges the host, not the port", () => {
    expect(isPubliclyFetchableHost("localhost:6379")).toBe(false);
    expect(isPubliclyFetchableHost("169.254.169.254:80")).toBe(false);
    expect(isPubliclyFetchableHost("[::1]:6379")).toBe(false);
    expect(isPubliclyFetchableHost("8.8.8.8:443")).toBe(true);
    expect(isPubliclyFetchableHost("github.com:443")).toBe(true);
  });
});

describe("isPubliclyFetchableHost: malformed input fails closed", () => {
  test("refuses what it cannot parse rather than guessing", () => {
    expect(isPubliclyFetchableHost("")).toBe(false);
    expect(isPubliclyFetchableHost("   ")).toBe(false);
    expect(isPubliclyFetchableHost("[::1")).toBe(false);
    expect(isPubliclyFetchableHost("fe80::1::2")).toBe(false);
    expect(isPubliclyFetchableHost("1:2:3:4:5:6:7:8:9")).toBe(false);
    expect(isPubliclyFetchableHost("1:2:3:4:5:6:7")).toBe(false);
    expect(isPubliclyFetchableHost("::gggg")).toBe(false);
    expect(isPubliclyFetchableHost("999.999.999.999")).toBe(false);
  });

  test("refuses a trailing root label with nothing before it", () => {
    expect(isPubliclyFetchableHost(".")).toBe(false);
    expect(isPubliclyFetchableHost("...")).toBe(false);
  });

  test("refuses a non-numeric port", () => {
    expect(isPubliclyFetchableHost("8.8.8.8:https")).toBe(false);
  });
});

describe("isPubliclyFetchableHost: legitimate avatar hosts", () => {
  test.each(MUST_DIAL)("allows %s", (host) => {
    expect(isPubliclyFetchableHost(host)).toBe(true);
  });

  test.each(MUST_NOT_DIAL)("refuses %s", (host) => {
    expect(isPubliclyFetchableHost(host)).toBe(false);
  });

  test("a list built from the two tables above covers both directions", () => {
    expect(MUST_NOT_DIAL.length).toBeGreaterThan(20);
    expect(MUST_DIAL.length).toBeGreaterThan(3);
    expect(new Set([...MUST_DIAL, ...MUST_NOT_DIAL]).size).toBe(MUST_DIAL.length + MUST_NOT_DIAL.length);
  });
});

describe("isPubliclyFetchableHost: what it deliberately does NOT do", () => {
  test("allows an arbitrary attacker-controlled hostname", () => {
    expect(isPubliclyFetchableHost("attacker.example")).toBe(true);
    expect(isPubliclyFetchableHost("a.very.deeply.nested.example.com")).toBe(true);
  });

  test("allows a public name that could resolve to anything", () => {
    expect(isPubliclyFetchableHost("some.public.name")).toBe(true);
  });
});

describe("isFetchableImageUrl", () => {
  test("requires an http(s) scheme AND a dialable host", () => {
    expect(isFetchableImageUrl("https://github.com/u.png")).toBe(true);
    expect(isFetchableImageUrl("http://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(isFetchableImageUrl("http://localhost:6379/")).toBe(false);
  });

  test("still refuses non-http schemes pointing at public hosts", () => {
    expect(isFetchableImageUrl("file:///etc/passwd")).toBe(false);
    expect(isFetchableImageUrl("javascript:alert(1)")).toBe(false);
    expect(isFetchableImageUrl("ftp://github.com/x")).toBe(false);
    expect(isFetchableImageUrl("gopher://github.com/x")).toBe(false);
  });

  test("refuses unparseable input", () => {
    expect(isFetchableImageUrl("")).toBe(false);
    expect(isFetchableImageUrl("not a url")).toBe(false);
    expect(isFetchableImageUrl("//github.com/x")).toBe(false);
  });

  test("keeps the real Slack and Cachet shapes working", () => {
    expect(isFetchableImageUrl("https://cachet.dunkirk.sh/users/U01234567/r")).toBe(true);
    expect(
      isFetchableImageUrl("https://avatars.slack-edge.com/T0252F2DH-1234567890-abcdef"),
    ).toBe(true);
    expect(isFetchableImageUrl("https://avatars.githubusercontent.com/u/1?v=4")).toBe(true);
    expect(isFetchableImageUrl("https://ca.slack-edge.com/80588/img/avatars/ava_0001-99.png")).toBe(true);
  });

  test("isHttpUrl on its own is unchanged and still permissive", () => {
    expect(isHttpUrl("http://169.254.169.254/")).toBe(true);
    expect(isHttpUrl("file:///etc/passwd")).toBe(false);
  });
});

describe("cache key stability", () => {
  test("avatarRevision is a stable sha1 prefix", () => {
    expect(avatarRevision("https://avatars.slack-edge.com/abc")).toBe(
      avatarRevision("https://avatars.slack-edge.com/abc"),
    );
    expect(avatarRevision("https://avatars.slack-edge.com/abc")).not.toBe(
      avatarRevision("https://avatars.slack-edge.com/abd"),
    );
    expect(avatarRevision("x")).toMatch(/^[a-f0-9]{10}$/);
  });

  test("avatarProxyUrl is unchanged in shape", () => {
    expect(avatarProxyUrl("user_1", "https://github.com/x")).toBe(
      `/api/avatar/user_1/${avatarRevision("https://github.com/x")}`,
    );
  });

  test("a blocked host still produces a normal proxy URL", () => {
    expect(avatarProxyUrl("user_1", "http://169.254.169.254/x")).toBe(
      `/api/avatar/user_1/${avatarRevision("http://169.254.169.254/x")}`,
    );
  });
});

describe("resolveAvatarSource", () => {
  test("prefers the auth profile photo, then the Slack cache", () => {
    expect(resolveAvatarSource({ image: "https://github.com/a.png", slackId: "U1" })).toBe(
      "https://github.com/a.png",
    );
    expect(resolveAvatarSource({ image: null, slackId: "U1" })).toBe(
      "https://cachet.dunkirk.sh/users/U1/r",
    );
    expect(resolveAvatarSource({ image: null, slackId: null })).toBeNull();
  });

  test("the Slack fallback it produces is a dialable host", () => {
    expect(isFetchableImageUrl(resolveAvatarSource({ image: null, slackId: "U01234567" })!)).toBe(true);
  });
});

describe("fetchPublicImage: redirect hops are re-checked", () => {
  let server: ReturnType<typeof Bun.serve>;
  let origin = "";
  let seen: string[] = [];

  beforeAll(() => {
    server = Bun.serve({
      port: 0,
      fetch(req) {
        const { pathname } = new URL(req.url);
        const img = () =>
          new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
            headers: { "content-type": "image/png" },
          });
        switch (pathname) {
          case "/direct":
            return img();
          case "/hop1":
            return new Response(null, { status: 302, headers: { location: "/hop2" } });
          case "/hop2":
            return new Response(null, { status: 302, headers: { location: "/direct" } });
          case "/relative":
            return new Response(null, { status: 302, headers: { location: "direct" } });
          case "/to-metadata":
            return new Response(null, {
              status: 302,
              headers: { location: "http://169.254.169.254/latest/meta-data/" },
            });
          case "/to-localhost":
            return new Response(null, {
              status: 302,
              headers: { location: "http://localhost:6379/" },
            });
          case "/to-private":
            return new Response(null, {
              status: 302,
              headers: { location: "http://192.168.1.1/admin" },
            });
          case "/to-file":
            return new Response(null, {
              status: 302,
              headers: { location: "file:///etc/passwd" },
            });
          case "/garbage-location":
            return new Response(null, { status: 302, headers: { location: "ht tp://[" } });
          case "/to-metadata-protocol-relative":
            return new Response(null, {
              status: 302,
              headers: { location: "//169.254.169.254/latest/meta-data/" },
            });
          case "/cross-host":
            return new Response(null, {
              status: 302,
              headers: { location: "http://other-public.test/direct" },
            });
          case "/no-location":
            return new Response(null, { status: 302 });
          case "/not-modified":
            return new Response(null, { status: 304 });
          case "/loop":
            return new Response(null, { status: 302, headers: { location: "/loop" } });
          default:
            return new Response("nope", { status: 404 });
        }
      },
    });
    origin = `http://127.0.0.1:${server.port}`;
  });

  afterAll(() => server.stop(true));

  function stubFetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw =
        typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      seen.push(raw);
      const u = new URL(raw);
      if (!u.hostname.endsWith("public.test")) {
        throw new Error(`blocked host reached the transport: ${raw}`);
      }
      return fetch(`${origin}${u.pathname}${u.search}`, init);
    }) as typeof fetch;
  }

  const pinned: ResolveHostAddresses = async (hostname) => {
    if (!hostname.endsWith("public.test")) {
      throw new Error(`DNS was consulted for ${hostname}`);
    }
    return [{ address: "93.184.216.34", family: 4 }];
  };

  test("follows a public redirect chain to the image", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/hop1", { fetchImpl: stubFetch(), resolveHostAddresses: pinned });
    expect(res).not.toBeNull();
    expect(res!.status).toBe(200);
    expect(res!.headers.get("content-type")).toBe("image/png");
    expect(seen).toEqual(["http://public.test/hop1", "http://public.test/hop2", "http://public.test/direct"]);
  });

  test("REFUSES a redirect to the cloud metadata address, and never dials it", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/to-metadata", { fetchImpl: stubFetch(), resolveHostAddresses: pinned });
    expect(res).toBeNull();
    expect(seen).toEqual(["http://public.test/to-metadata"]);
  });

  test("REFUSES a redirect to localhost and to RFC1918", async () => {
    for (const path of ["/to-localhost", "/to-private"]) {
      seen = [];
      const res = await fetchPublicImage(`http://public.test${path}`, { fetchImpl: stubFetch(), resolveHostAddresses: pinned });
      expect(res).toBeNull();
      expect(seen).toEqual([`http://public.test${path}`]);
    }
  });

  test("REFUSES a redirect to a file: URL", async () => {
    seen = [];
    expect(await fetchPublicImage("http://public.test/to-file", { fetchImpl: stubFetch(), resolveHostAddresses: pinned })).toBeNull();
    expect(seen).toEqual(["http://public.test/to-file"]);
  });

  test("REFUSES a protocol-relative Location pointing at metadata", async () => {
    seen = [];
    expect(
      await fetchPublicImage("http://public.test/to-metadata-protocol-relative", {
        fetchImpl: stubFetch(),
        resolveHostAddresses: pinned,
      }),
    ).toBeNull();
    expect(seen).toEqual(["http://public.test/to-metadata-protocol-relative"]);
  });

  test("a relative Location stays on the host that sent it", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/garbage-location", {
      fetchImpl: stubFetch(),
      resolveHostAddresses: pinned,
    });
    expect(res!.url.startsWith(origin)).toBe(true);
    for (const url of seen) expect(new URL(url).hostname).toBe("public.test");
  });

  test("follows a redirect to a different PUBLIC host", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/cross-host", { fetchImpl: stubFetch(), resolveHostAddresses: pinned });
    expect(res!.status).toBe(200);
    expect(seen).toEqual(["http://public.test/cross-host", "http://other-public.test/direct"]);
  });

  test("a 304 is returned as-is, not chased", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/not-modified", { fetchImpl: stubFetch(), resolveHostAddresses: pinned });
    expect(res!.status).toBe(304);
    expect(seen).toEqual(["http://public.test/not-modified"]);
  });

  test("a redirect with no Location is returned as-is", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/no-location", { fetchImpl: stubFetch(), resolveHostAddresses: pinned });
    expect(res!.status).toBe(302);
    expect(seen).toEqual(["http://public.test/no-location"]);
  });

  test("follows a relative Location", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/relative", { fetchImpl: stubFetch(), resolveHostAddresses: pinned });
    expect(res!.status).toBe(200);
    expect(seen).toEqual(["http://public.test/relative", "http://public.test/direct"]);
  });

  test("terminates on a redirect loop instead of spinning to the timeout", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/loop", { fetchImpl: stubFetch(), resolveHostAddresses: pinned });
    expect(res!.status).toBe(302);
    expect(seen.length).toBe(AVATAR_MAX_REDIRECTS + 1);
  });

  test("respects a caller-supplied hop limit", async () => {
    seen = [];
    await fetchPublicImage("http://public.test/hop1", { fetchImpl: stubFetch(), resolveHostAddresses: pinned, maxRedirects: 0 });
    expect(seen).toEqual(["http://public.test/hop1"]);
  });

  test("refuses a blocked start URL without attempting any request", async () => {
    seen = [];
    expect(
      await fetchPublicImage("http://169.254.169.254/latest/meta-data/", { fetchImpl: stubFetch(), resolveHostAddresses: pinned }),
    ).toBeNull();
    expect(seen).toEqual([]);
  });

  test("sends accept: image/* on every hop, not just the first", async () => {
    const accepts: (string | null)[] = [];
    const spy: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      accepts.push(new Headers(init?.headers).get("accept"));
      const raw =
        typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      const u = new URL(raw);
      return fetch(`${origin}${u.pathname}`, init);
    }) as typeof fetch;
    await fetchPublicImage("http://public.test/hop1", { fetchImpl: spy, resolveHostAddresses: pinned });
    expect(accepts).toEqual(["image/*", "image/*", "image/*"]);
  });

  test("propagates a network failure rather than reporting it as a refusal", async () => {
    const dead = (async (): Promise<Response> => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    await expect(
      fetchPublicImage("http://public.test/direct", { fetchImpl: dead, resolveHostAddresses: pinned }),
    ).rejects.toThrow("ECONNREFUSED");
  });

  test("the default hop budget is a small positive integer", async () => {
    expect(AVATAR_MAX_REDIRECTS).toBeGreaterThan(0);
    expect(AVATAR_MAX_REDIRECTS).toBeLessThanOrEqual(5);
  });
});

describe("pinPublicHost: the name is resolved and every answer is judged", () => {
  const PUBLIC: ResolvedAddress[] = [{ address: "93.184.216.34", family: 4 }];

  test("returns the resolved addresses for a clean public name", async () => {
    const resolve: ResolveHostAddresses = async () => PUBLIC;
    expect(await pinPublicHost("avatars.slack-edge.com", resolve)).toEqual(PUBLIC);
  });

  test("REFUSES a public name whose second answer is loopback", async () => {
    const resolve: ResolveHostAddresses = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ];
    expect(await pinPublicHost("rebind.example", resolve)).toBeNull();
  });

  test("REFUSES a name that points at the cloud metadata address", async () => {
    const resolve: ResolveHostAddresses = async () => [
      { address: "169.254.169.254", family: 4 },
    ];
    expect(await pinPublicHost("metadata.example", resolve)).toBeNull();
  });

  test("REFUSES RFC1918 and unique-local v6 in every spelling", async () => {
    for (const address of [
      "10.1.2.3",
      "172.20.0.1",
      "192.168.5.5",
      "fd00::1",
      "::ffff:127.0.0.1",
    ]) {
      const resolve: ResolveHostAddresses = async () => [{ address, family: 4 }];
      expect(await pinPublicHost("rebind.example", resolve), address).toBeNull();
    }
  });

  test("REFUSES when DNS fails outright rather than treating it as public", async () => {
    const resolve: ResolveHostAddresses = async () => {
      throw new Error("ENOTFOUND");
    };
    expect(await pinPublicHost("nope.example", resolve)).toBeNull();
  });

  test("REFUSES a name with no answers at all", async () => {
    const resolve: ResolveHostAddresses = async () => [];
    expect(await pinPublicHost("empty.example", resolve)).toBeNull();
  });

  test("a literal IP needs no DNS and is judged on its own", async () => {
    let asked = 0;
    const resolve: ResolveHostAddresses = async () => {
      asked++;
      return PUBLIC;
    };
    expect(await pinPublicHost("8.8.8.8", resolve)).toEqual([
      { address: "8.8.8.8", family: 4 },
    ]);
    expect(await pinPublicHost("127.0.0.1", resolve)).toBeNull();
    expect(await pinPublicHost("[::1]", resolve)).toBeNull();
    expect(await pinPublicHost("2001:4860:4860::8888", resolve)).toEqual([
      { address: "2001:4860:4860::8888", family: 6 },
    ]);
    expect(asked).toBe(0);
  });
});

describe("fetchPinnedImage: the socket goes to the address that was checked", () => {
  let upstream: ReturnType<typeof Bun.serve>;
  let port = 0;

  beforeAll(() => {
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        if (new URL(req.url).pathname === "/huge") {
          return new Response(new Uint8Array(64 * 1024), {
            headers: { "content-type": "image/png" },
          });
        }
        return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
          headers: { "content-type": "image/png" },
        });
      },
    });
    port = server.port ?? 0;
    upstream = server;
  });

  afterAll(() => upstream.stop(true));

  test("dials the pinned address even though the hostname is unresolvable", async () => {
    const res = await fetchPinnedImage(
      new URL(`http://pinned.invalid:${port}/direct`),
      [{ address: "127.0.0.1", family: 4 }],
    );
    expect(res).not.toBeNull();
    expect(res!.status).toBe(200);
    expect(res!.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await res!.arrayBuffer())).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    );
  });

  test("refuses an upstream body over the byte cap instead of buffering it", async () => {
    await expect(
      fetchPinnedImage(new URL(`http://pinned.invalid:${port}/huge`), [
        { address: "127.0.0.1", family: 4 },
      ], { maxBytes: 1024 }),
    ).rejects.toThrow("upstream_body_too_large");
  });

  test("a transport failure surfaces as an error, not a silent null", async () => {
    await expect(
      fetchPinnedImage(new URL("http://pinned.invalid:9/direct"), [
        { address: "127.0.0.1", family: 4 },
      ], { timeoutMs: 2000 }),
    ).rejects.toThrow();
  });

  test("an https source that is a literal IP does not trip the SNI guard", async () => {
    let message = "";
    try {
      const res = await fetchPinnedImage(new URL("https://8.8.8.8/x"), [
        { address: "8.8.8.8", family: 4 },
      ], { timeoutMs: 2000 });
      message = res === null ? "refused" : `status ${res.status}`;
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).not.toContain("ServerName");
  });

  test("the upstream cap sits above the route's own 512KB cap", () => {
    expect(MAX_UPSTREAM_BYTES).toBeGreaterThan(512 * 1024);
  });
});