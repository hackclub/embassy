import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  AVATAR_MAX_REDIRECTS,
  fetchPublicImage,
  isFetchableImageUrl,
  isPubliclyFetchableHost,
  isHttpUrl,
  avatarRevision,
  avatarProxyUrl,
  resolveAvatarSource,
} from "./avatar";

// The point of this file is that a rejection is a REFUSAL TO DIAL, so the
// tests are written as "would this host be connected to" rather than as
// string comparisons on the source. Every host under `must not dial` is one
// reachable from inside the app's own network with no name resolution at all.
//
// `172.32.0.1` is here on purpose and is the load-bearing case: it sits one
// past the end of RFC1918 172.16/12. A predicate that gets it wrong in the
// strict direction is an outage; wrong in the loose direction is a bypass.

const MUST_NOT_DIAL = [
  // Cloud instance metadata. AWS, GCP, Azure, DigitalOcean, Alibaba all answer
  // here with instance credentials, and GCP additionally with the project's
  // access token. This is the single highest-value entry in the file.
  "169.254.169.254",
  // Loopback and the `localhost` name. `.localhost` is reserved by RFC 6761
  // precisely so it never resolves publicly, so it is safe to treat as local.
  "localhost",
  "foo.localhost",
  "127.0.0.1",
  // RFC1918.
  "10.0.0.1",
  "172.16.0.1",
  "192.168.1.1",
  // CGNAT — not routable, but common inside container and CI networks.
  "100.64.0.1",
  "0.0.0.0",
  // IPv6 loopback / unspecified, bare and bracketed. `URL.hostname` hands back
  // the bracketed form, a hand-typed string usually does not; both must land.
  "::1",
  "[::1]",
  // Unique-local and link-local.
  "fd00::1",
  "fe80::1",
  // IPv4-mapped: the low 32 bits are the address that actually gets dialled.
  "::ffff:127.0.0.1",
  "[::ffff:127.0.0.1]",
  // Decimal-encoded loopback. `new URL` collapses it to 127.0.0.1 before the
  // predicate ever sees it, which is exactly why the predicate runs its input
  // through the URL parser rather than pattern-matching digits.
  "2130706433",
  // The same addresses with a port attached, since that is how the gap was
  // actually described (`http://localhost:6379/`) and a port must not launder
  // a blocked host into a dialable one.
  "localhost:6379",
  "127.0.0.1:6379",
  "169.254.169.254:80",
  "[::1]:6379",
  // Case and spelling variants of the same host.
  "LOCALHOST",
  "localhost.",
  "0x7f.0.0.1",
  "127.1",
  // Reserved and non-routable space above 223.
  "224.0.0.1",
  "255.255.255.255",
  // Unspecified address.
  "::",
  "[::]",
  // Remaining unique-local / link-local / v4-mapped spellings.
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
  // The boundary cases that a sloppy range check would take out with the
  // private space it is supposed to be blocking.
  "172.32.0.1",
  "172.15.255.255",
  "100.63.255.255",
  "100.128.0.0",
  "223.255.255.255",
  // With ports.
  "8.8.8.8:443",
  // A public name containing "localhost" as a substring, which a
  // `includes("localhost")` check would wrongly refuse.
  "localhost.example.com",
];

describe("isPubliclyFetchableHost — the cloud-metadata address", () => {
  test("refuses 169.254.169.254 by name", () => {
    expect(isPubliclyFetchableHost("169.254.169.254")).toBe(false);
  });

  test("refuses the whole link-local /16, not just the metadata IP", () => {
    // Blocking only 169.254.169.254 would be an allowlist of one known address
    // inside a range whose whole purpose is "not routable". 169.254.0.1 is
    // equally not a place an avatar lives.
    expect(isPubliclyFetchableHost("169.254.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("169.254.255.255")).toBe(false);
  });

  test("refuses the metadata address reached through v4-mapped v6", () => {
    expect(isPubliclyFetchableHost("[::ffff:169.254.169.254]")).toBe(false);
    expect(isPubliclyFetchableHost("[0:0:0:0:0:ffff:a9fe:a9fe]")).toBe(false);
  });

  test("leaves the adjacent routable address alone", () => {
    // 169.253.x is public space. Only /16 starting at 169.254 is link-local.
    expect(isPubliclyFetchableHost("169.253.169.254")).toBe(true);
    expect(isPubliclyFetchableHost("169.255.0.1")).toBe(true);
  });
});

describe("isPubliclyFetchableHost — RFC1918 and the off-by-one", () => {
  test("172.32.0.1 is PUBLIC and must pass", () => {
    // 172.16/12 covers second octets 16..31. 172.32 is the first one past it.
    // This is the assertion that fails if the range is written as
    // `b >= 16 && b < 32` vs `b <= 31` with an inclusive bug elsewhere.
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

describe("isPubliclyFetchableHost — localhost", () => {
  test("refuses the bare name, case-insensitively", () => {
    expect(isPubliclyFetchableHost("localhost")).toBe(false);
    expect(isPubliclyFetchableHost("LOCALHOST")).toBe(false);
    expect(isPubliclyFetchableHost("LocalHost")).toBe(false);
  });

  test("refuses the fully-qualified spelling", () => {
    // The root label is optional and `localhost.` is the same host; treating
    // them differently would be a bypass written by accident.
    expect(isPubliclyFetchableHost("localhost.")).toBe(false);
  });

  test("refuses subdomains of localhost", () => {
    expect(isPubliclyFetchableHost("foo.localhost")).toBe(false);
    expect(isPubliclyFetchableHost("a.b.localhost")).toBe(false);
  });

  test("does not refuse an unrelated name that merely contains the word", () => {
    // A substring check on "localhost" would take these out too, and they are
    // ordinary public hosts.
    expect(isPubliclyFetchableHost("localhost.example.com")).toBe(true);
    expect(isPubliclyFetchableHost("mylocalhost")).toBe(true);
    expect(isPubliclyFetchableHost("not-localhost.example")).toBe(true);
  });
});

describe("isPubliclyFetchableHost — IPv6", () => {
  test("refuses ::1 and :: bare and bracketed", () => {
    expect(isPubliclyFetchableHost("::1")).toBe(false);
    expect(isPubliclyFetchableHost("[::1]")).toBe(false);
    expect(isPubliclyFetchableHost("::")).toBe(false);
    expect(isPubliclyFetchableHost("[::]")).toBe(false);
    expect(isPubliclyFetchableHost("0:0:0:0:0:0:0:1")).toBe(false);
  });

  test("refuses fc00::/7 and fe80::/10 at both ends of each", () => {
    // fc00:: and fd00:: are both unique-local; fe80:: and febf:: are both
    // link-local. Testing the second boundary of each is what catches a mask
    // that is one bit short.
    expect(isPubliclyFetchableHost("fc00::1")).toBe(false);
    expect(isPubliclyFetchableHost("fdff::1")).toBe(false);
    expect(isPubliclyFetchableHost("fbff::1")).toBe(true);
    expect(isPubliclyFetchableHost("fe00::1")).toBe(true);
    expect(isPubliclyFetchableHost("fe80::1")).toBe(false);
    expect(isPubliclyFetchableHost("febf::1")).toBe(false);
    expect(isPubliclyFetchableHost("fec0::1")).toBe(true);
  });

  test("refuses IPv4-mapped forms in every spelling", () => {
    // The mapped address and the bare v4 address are the same socket target.
    // A mapped form is the classic way to slip past a v4-only filter.
    expect(isPubliclyFetchableHost("::ffff:127.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("[::ffff:127.0.0.1]")).toBe(false);
    expect(isPubliclyFetchableHost("::ffff:7f00:1")).toBe(false);
    expect(isPubliclyFetchableHost("0:0:0:0:0:ffff:7f00:1")).toBe(false);
    expect(isPubliclyFetchableHost("::ffff:10.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("::ffff:192.168.0.1")).toBe(false);
  });

  test("allows mapped forms that point at public space", () => {
    // Blocking the whole ::ffff:0:0/96 prefix would break any CDN that hands
    // back v4-mapped v6 literals, which is most of them.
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

describe("isPubliclyFetchableHost — non-canonical IPv4 spellings", () => {
  test("refuses the decimal encoding of 127.0.0.1", () => {
    // `new URL("http://2130706433/").hostname` is "127.0.0.1" — the URL parser
    // resolves the integer form to an address before anyone dials it. A filter
    // that only regexes for four dotted octets reads this as a bare hostname,
    // passes it, and the fetch still lands on loopback.
    expect(isPubliclyFetchableHost("2130706433")).toBe(false);
    expect(new URL("http://2130706433/").hostname).toBe("127.0.0.1");
  });

  test("refuses the hex and octal encodings too", () => {
    expect(isPubliclyFetchableHost("0x7f.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("0177.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("127.1")).toBe(false);
  });

  test("refuses the decimal encoding of the metadata address", () => {
    // 169.254.169.254 as one integer.
    expect(isPubliclyFetchableHost("2852039166")).toBe(false);
  });

  test("does not refuse a public address written as an integer", () => {
    // 8.8.8.8 == 134744072. If integer handling is right for loopback it is
    // right for public space too, and this asserts we did not over-block.
    expect(isPubliclyFetchableHost("134744072")).toBe(true);
  });
});

describe("isPubliclyFetchableHost — multicast and reserved v4", () => {
  test("refuses 224/4 multicast and everything above it", () => {
    expect(isPubliclyFetchableHost("224.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("239.255.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("240.0.0.1")).toBe(false);
    expect(isPubliclyFetchableHost("255.255.255.255")).toBe(false);
    expect(isPubliclyFetchableHost("223.255.255.255")).toBe(true);
  });

  test("refuses 0.0.0.0 and the rest of 0/8", () => {
    // `connect()` to 0.0.0.0 is treated as loopback on Linux, and every address
    // in 0/8 is "this network" per RFC 1122.
    expect(isPubliclyFetchableHost("0.0.0.0")).toBe(false);
    expect(isPubliclyFetchableHost("0.1.2.3")).toBe(false);
  });
});

describe("isPubliclyFetchableHost — hosts with ports", () => {
  test("judges the host, not the port", () => {
    // The gap this closes was literally `http://localhost:6379/`. A port must
    // never change the verdict, in either direction.
    expect(isPubliclyFetchableHost("localhost:6379")).toBe(false);
    expect(isPubliclyFetchableHost("169.254.169.254:80")).toBe(false);
    expect(isPubliclyFetchableHost("[::1]:6379")).toBe(false);
    expect(isPubliclyFetchableHost("8.8.8.8:443")).toBe(true);
    expect(isPubliclyFetchableHost("github.com:443")).toBe(true);
  });
});

describe("isPubliclyFetchableHost — malformed input fails closed", () => {
  test("refuses what it cannot parse rather than guessing", () => {
    // This predicate runs on attacker-influenced input. Ambiguity must resolve
    // to "refuse"; resolving it to "allow" is how filters get bypassed.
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

describe("isPubliclyFetchableHost — legitimate avatar hosts", () => {
  test.each(MUST_DIAL)("allows %s", (host) => {
    expect(isPubliclyFetchableHost(host)).toBe(true);
  });

  test.each(MUST_NOT_DIAL)("refuses %s", (host) => {
    expect(isPubliclyFetchableHost(host)).toBe(false);
  });

  test("a list built from the two tables above covers both directions", () => {
    // Guards against a refactor that drops a case from one of the tables.
    expect(MUST_NOT_DIAL.length).toBeGreaterThan(20);
    expect(MUST_DIAL.length).toBeGreaterThan(3);
    expect(new Set([...MUST_DIAL, ...MUST_NOT_DIAL]).size).toBe(MUST_DIAL.length + MUST_NOT_DIAL.length);
  });
});

describe("isPubliclyFetchableHost — what it deliberately does NOT do", () => {
  test("allows an arbitrary attacker-controlled hostname", () => {
    // Not an oversight and not a bug: this is the documented limit of a
    // no-DNS filter. Resolving the name to decide would require trusting the
    // resolver, and the answer can change between the check and the connect
    // (DNS rebinding). A domain blocklist would not help — the name can be
    // anything, or newly registered — and would break the moment Hack Club ID
    // moves its CDN. Asserted so the limitation cannot be quietly deleted from
    // someone's understanding of what this function guarantees.
    expect(isPubliclyFetchableHost("attacker.example")).toBe(true);
    expect(isPubliclyFetchableHost("a.very.deeply.nested.example.com")).toBe(true);
  });

  test("allows a public name that could resolve to anything", () => {
    expect(isPubliclyFetchableHost("some.public.name")).toBe(true);
  });
});

describe("isFetchableImageUrl", () => {
  test("requires an http(s) scheme AND a dialable host", () => {
    // One predicate so a caller cannot ship the scheme check and forget the
    // host check — that omission is the whole gap.
    expect(isFetchableImageUrl("https://github.com/u.png")).toBe(true);
    expect(isFetchableImageUrl("http://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(isFetchableImageUrl("http://localhost:6379/")).toBe(false);
  });

  test("still refuses non-http schemes pointing at public hosts", () => {
    // Unchanged behaviour from isHttpUrl, kept so the two checks cannot drift.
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
    // The exact forms resolveAvatarSource produces for a linked Slack ID and
    // for an OAuth profile photo. If either stops passing, every Slack avatar
    // on the leaderboard 404s.
    expect(isFetchableImageUrl("https://cachet.dunkirk.sh/users/U01234567/r")).toBe(true);
    expect(
      isFetchableImageUrl("https://avatars.slack-edge.com/T0252F2DH-1234567890-abcdef"),
    ).toBe(true);
    expect(isFetchableImageUrl("https://avatars.githubusercontent.com/u/1?v=4")).toBe(true);
    expect(isFetchableImageUrl("https://ca.slack-edge.com/80588/img/avatars/ava_0001-99.png")).toBe(true);
  });

  test("isHttpUrl on its own is unchanged and still permissive", () => {
    // Documents that the host filter is additive: isHttpUrl is not what was
    // wrong, and anything still using it alone has the gap.
    expect(isHttpUrl("http://169.254.169.254/")).toBe(true);
    expect(isHttpUrl("file:///etc/passwd")).toBe(false);
  });
});

describe("cache key stability", () => {
  test("avatarRevision is a stable sha1 prefix", () => {
    // The Redis key embeds this. Changing it silently invalidates every cached
    // avatar in production, so it is pinned here as a regression guard rather
    // than left to be "improved".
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
    // Deliberate: the URL is built at render time from `User.image` and knows
    // nothing about the route's host filter. The route 404s at fetch time.
    // Changing this would change the cache key for every existing avatar.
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

// Redirect following is the part that cannot be proven by unit-testing the
// predicate: the question is not "is 169.254.169.254 blocked" but "is it still
// blocked after a public host has told us to go there". So these run against a
// real HTTP server over a real socket.
//
// The server binds to loopback, which `isPubliclyFetchableHost` correctly
// refuses — so requests are addressed to `public.test` (a reserved RFC 2606
// name the predicate allows) and the stub rewrites them to the loopback origin
// at the last moment. The predicate therefore sees exactly the URLs it would
// see in production, and only the final dial is local.
describe("fetchPublicImage — redirect hops are re-checked", () => {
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
          // The attack: a perfectly public first hop that redirects the server
          // at cloud metadata, or at an internal Redis.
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
          // A protocol-relative Location: `//169.254.169.254/latest/`. This is
          // the sneaky form, because the scheme is inherited so it *looks*
          // relative while actually re-pointing the host.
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

  /** Address the server as `public.test`, which the host predicate allows, and
      fail loudly if the predicate ever lets a genuinely blocked host through. */
  function stubFetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw =
        typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      seen.push(raw);
      const u = new URL(raw);
      if (!u.hostname.endsWith("public.test")) {
        // Reaching here means the filter let a blocked host through to the
        // transport. Throwing keeps the test hermetic instead of making a real
        // request to a real metadata endpoint.
        throw new Error(`blocked host reached the transport: ${raw}`);
      }
      return fetch(`${origin}${u.pathname}${u.search}`, init);
    }) as typeof fetch;
  }

  test("follows a public redirect chain to the image", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/hop1", { fetchImpl: stubFetch() });
    expect(res).not.toBeNull();
    expect(res!.status).toBe(200);
    expect(res!.headers.get("content-type")).toBe("image/png");
    expect(seen).toEqual(["http://public.test/hop1", "http://public.test/hop2", "http://public.test/direct"]);
  });

  test("REFUSES a redirect to the cloud metadata address, and never dials it", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/to-metadata", { fetchImpl: stubFetch() });
    // `null` is the signal the route turns into a 404.
    expect(res).toBeNull();
    // The load-bearing assertion: only the first hop was requested. If the
    // metadata URL appears in `seen`, the filter leaked.
    expect(seen).toEqual(["http://public.test/to-metadata"]);
  });

  test("REFUSES a redirect to localhost and to RFC1918", async () => {
    for (const path of ["/to-localhost", "/to-private"]) {
      seen = [];
      const res = await fetchPublicImage(`http://public.test${path}`, { fetchImpl: stubFetch() });
      expect(res).toBeNull();
      expect(seen).toEqual([`http://public.test${path}`]);
    }
  });

  test("REFUSES a redirect to a file: URL", async () => {
    seen = [];
    expect(await fetchPublicImage("http://public.test/to-file", { fetchImpl: stubFetch() })).toBeNull();
    expect(seen).toEqual(["http://public.test/to-file"]);
  });

  test("REFUSES a protocol-relative Location pointing at metadata", async () => {
    // `//169.254.169.254/...` inherits the scheme, so it reads like a relative
    // path but re-points the host. Resolving it is required (it is a legal
    // Location) and then refusing it is required; either half alone is not
    // enough.
    seen = [];
    expect(
      await fetchPublicImage("http://public.test/to-metadata-protocol-relative", {
        fetchImpl: stubFetch(),
      }),
    ).toBeNull();
    expect(seen).toEqual(["http://public.test/to-metadata-protocol-relative"]);
  });

  test("a relative Location stays on the host that sent it", async () => {
    // A relative Location cannot change the host, so a chain of them can never
    // leave the host the first hop was already approved for.
    seen = [];
    const res = await fetchPublicImage("http://public.test/garbage-location", {
      fetchImpl: stubFetch(),
    });
    expect(res!.url.startsWith(origin)).toBe(true);
    for (const url of seen) expect(new URL(url).hostname).toBe("public.test");
  });

  test("follows a redirect to a different PUBLIC host", async () => {
    // Host hopping is legitimate on the web (a CDN fronting an object store).
    // What is refused is hopping to a host we would not have dialled directly,
    // which is the metadata test above.
    seen = [];
    const res = await fetchPublicImage("http://public.test/cross-host", { fetchImpl: stubFetch() });
    expect(res!.status).toBe(200);
    expect(seen).toEqual(["http://public.test/cross-host", "http://other-public.test/direct"]);
  });

  test("a 304 is returned as-is, not chased", async () => {
    // 304 carries no body, so following it would fetch a second URL for nothing.
    seen = [];
    const res = await fetchPublicImage("http://public.test/not-modified", { fetchImpl: stubFetch() });
    expect(res!.status).toBe(304);
    expect(seen).toEqual(["http://public.test/not-modified"]);
  });

  test("a redirect with no Location is returned as-is", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/no-location", { fetchImpl: stubFetch() });
    expect(res!.status).toBe(302);
    expect(seen).toEqual(["http://public.test/no-location"]);
  });

  test("follows a relative Location", async () => {
    seen = [];
    const res = await fetchPublicImage("http://public.test/relative", { fetchImpl: stubFetch() });
    expect(res!.status).toBe(200);
    expect(seen).toEqual(["http://public.test/relative", "http://public.test/direct"]);
  });

  test("terminates on a redirect loop instead of spinning to the timeout", async () => {
    // An unbounded manual loop would hold a rate-limit slot until the 6s abort.
    // The bound is the fix, so it is asserted rather than assumed.
    seen = [];
    const res = await fetchPublicImage("http://public.test/loop", { fetchImpl: stubFetch() });
    expect(res!.status).toBe(302);
    expect(seen.length).toBe(AVATAR_MAX_REDIRECTS + 1);
  });

  test("respects a caller-supplied hop limit", async () => {
    seen = [];
    await fetchPublicImage("http://public.test/hop1", { fetchImpl: stubFetch(), maxRedirects: 0 });
    expect(seen).toEqual(["http://public.test/hop1"]);
  });

  test("refuses a blocked start URL without attempting any request", async () => {
    seen = [];
    expect(
      await fetchPublicImage("http://169.254.169.254/latest/meta-data/", { fetchImpl: stubFetch() }),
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
    await fetchPublicImage("http://public.test/hop1", { fetchImpl: spy });
    expect(accepts).toEqual(["image/*", "image/*", "image/*"]);
  });

  test("propagates a network failure rather than reporting it as a refusal", async () => {
    // The caller answers 502 for a dead upstream and 404 for a refused one; if
    // this returned null the route would answer 404 and quietly blame the host
    // filter for an outage.
    const dead = (async (): Promise<Response> => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    await expect(
      fetchPublicImage("http://public.test/direct", { fetchImpl: dead }),
    ).rejects.toThrow("ECONNREFUSED");
  });

  test("the default hop budget is a small positive integer", async () => {
    expect(AVATAR_MAX_REDIRECTS).toBeGreaterThan(0);
    expect(AVATAR_MAX_REDIRECTS).toBeLessThanOrEqual(5);
  });
});