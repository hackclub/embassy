import { createHash } from "node:crypto";
import { slackAvatarUrl } from "@/lib/slack-avatar";

/** The upstream a maker's avatar is served from: their auth profile photo
    first, then the Slack cache by linked Slack ID. Mirrors the order the
    leaderboard already used, so moving through the proxy changes nothing
    about which picture a maker sees. */
export function resolveAvatarSource(user: {
  image: string | null;
  slackId: string | null;
}): string | null {
  return user.image ?? slackAvatarUrl(user.slackId);
}

/** Only http(s) is proxied. `image` is written by the OAuth sign-in profile
    (auth.ts) and is not user-editable, but a `javascript:` or `file:` value
    must never become an outbound fetch target. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** Non-routable IPv4, as (first octet, second-octet low, second-octet high).
    `null` for `lo`/`hi` means "every value of the second octet", i.e. a /8.

    Stored as data rather than inlined as `if`s so that each block's
    justification sits directly above the number it justifies, and so the /12
    and /10 boundaries are one readable inclusive `lo`/`hi` pair instead of an
    `&&`/`||` that can be off by one. */
const BLOCKED_V4: ReadonlyArray<readonly [number, number | null, number | null]> = [
  // "This network" (RFC 1122), the whole /8 — not just 0.0.0.0, which is also
  // the wildcard bind address and which `connect()` treats as loopback on Linux.
  [0, null, null],
  // RFC 1918 private, the whole /8.
  [10, null, null],
  // RFC 1918 private. The only entry that is not a /16 in its second octet, and
  // so the only one where the boundary is a real off-by-one risk: inclusive
  // 16..31, which means `172.15.x` and `172.32.x` are PUBLIC and must pass.
  [172, 16, 31],
  // RFC 1918 private.
  [192, 168, 168],
  // RFC 6598 carrier-grade NAT. Not routable on the public internet, and very
  // common in container, cluster and CI networks.
  [100, 64, 127],
  // RFC 1122 loopback — the whole /8, not just 127.0.0.1.
  [127, null, null],
  // RFC 3927 link-local. THIS IS THE CLOUD-METADATA RANGE: on AWS, GCP, Azure,
  // DigitalOcean and Alibaba, `169.254.169.254` serves instance credentials,
  // user-data and — on GCP — the project's access token to anything that can
  // make an HTTP request from inside the instance. Whether this app sits on a
  // cloud instance with an IMDS endpoint is a deployment fact I cannot see from
  // the code, and the request costs an attacker nothing, so it is refused by
  // name rather than on a guess about topology.
  [169, 254, 254],
];

/** A parsed dotted quad, or null if `host` is not one. Typed as a 4-tuple
    rather than `number[]` so reading an octet is a checked operation under
    `noUncheckedIndexedAccess` instead of a silent `undefined`. */
function parseIPv4(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    out.push(n);
  }
  return [out[0]!, out[1]!, out[2]!, out[3]!];
}

function isBlockedIPv4(a: number, b: number): boolean {
  for (const [first, lo, hi] of BLOCKED_V4) {
    if (a !== first) continue;
    // A null bound is a /8 and matches every second octet; otherwise the
    // bounds are inclusive, which is what makes 172.31 blocked and 172.32 free.
    if (lo === null || (b >= lo && b <= hi!)) return true;
  }
  // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, 255.255.255.255 broadcast —
  // a single `>= 224` covers all three, and none of them is ever a real avatar.
  return a >= 224;
}

function parseIPv6(host: string): number[] | null {
  if (!host.includes(":")) return null;
  let text = host;
  // A trailing dotted quad is IPv4 syntax wearing an IPv6 costume
  // (`::ffff:127.0.0.1`). Rewrite it to the two hex groups it abbreviates.
  const v4Tail = /\d{1,3}(?:\.\d{1,3}){3}$/.exec(text);
  if (v4Tail) {
    const tail = v4Tail[0];
    if (!tail) return null;
    const v4 = parseIPv4(tail);
    if (!v4) return null;
    const high = ((v4[0] << 8) | v4[1]).toString(16);
    const low = ((v4[2] << 8) | v4[3]).toString(16);
    text = `${text.slice(0, v4Tail.index)}${high}:${low}`;
  }
  const compress = text.indexOf("::");
  if (compress !== text.lastIndexOf("::")) return null;
  const toGroups = (part: string) =>
    part === "" ? [] : part.split(":").map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  const head = toGroups(compress === -1 ? text : text.slice(0, compress));
  const tail = compress === -1 ? [] : toGroups(text.slice(compress + 2));
  if ([...head, ...tail].some(Number.isNaN)) return null;
  if (compress === -1) return head.length === 8 ? head : null;
  // `::` stands for at least one group of zeros, so the two halves may occupy
  // at most seven of the eight.
  const fill = 8 - head.length - tail.length;
  if (fill < 1) return null;
  return [...head, ...new Array<number>(fill).fill(0), ...tail];
}

function isBlockedIPv6(groups: number[]): boolean {
  // `parseIPv6` only ever returns exactly eight groups; anything else is a bug
  // in the parser rather than an address, and a bug must not become an allow.
  if (groups.length !== 8) return true;
  const [g0, g1, g2, g3, g4, g5, g6] = groups as [
    number, number, number, number, number, number, number, number,
  ];
  // `::/96` covers the unspecified address, ::1, and the deprecated
  // IPv4-compatible form; `::ffff:0:0/96` is IPv4-mapped. Both smuggle an IPv4
  // address in the low 32 bits, and the smuggled address is what the socket
  // layer would actually dial — so it is judged by the IPv4 rules.
  //
  // The low 32 bits are ONE address, not two: group 6 is the first 16 bits of
  // it and group 7 is the last 16. Testing both groups as though they were
  // separate addresses reads `::ffff:172.32.0.1` as "172.32" plus "0.1" and
  // refuses it on the second half's 0/8 — a public address blocked. Only the
  // top 32 bits carry the octets `isBlockedIPv4` looks at, so one call is
  // both sufficient and correct.
  const zero96 = [g0, g1, g2, g3, g4, g5].every((g) => g === 0);
  const mapped = [g0, g1, g2, g3, g4].every((g) => g === 0) && g5 === 0xffff;
  if (zero96 || mapped) return isBlockedIPv4(g6 >> 8, g6 & 0xff);
  // Unique-local, fc00::/7 (fc00:: and fd00:: — private inside a site).
  if ((g0 & 0xfe00) === 0xfc00) return true;
  // Link-local, fe80::/10.
  if ((g0 & 0xffc0) === 0xfe80) return true;
  // Multicast, ff00::/8 — the v6 analogue of the 224/4 rule above.
  if ((g0 & 0xff00) === 0xff00) return true;
  return false;
}

/**
 * Is `host` something the server may fetch on behalf of a session?
 *
 * **WHAT THIS IS NOT.** It is not a security boundary, and it is not written
 * to look like one. A hostname that is not an IP literal (`attacker.example`)
 * is deliberately ALLOWED. Deciding whether it is safe means resolving it, and
 * every answer a resolver gives now can be a different answer on the connect:
 * that is DNS rebinding, and it defeats a blocklist of domains just as
 * completely as it defeats a blocklist of resolved IPs. A list of "known bad
 * CDN names" would also break the moment Hack Club ID moves its avatar host,
 * turning a defence into an outage. So this is a cheap first filter that
 * removes the addresses reachable with no name resolution at all — the ones an
 * attacker would try first, and the ones a misconfiguration exposes by
 * accident. Anything it misses is a gap; see the limits documented at the call
 * site.
 *
 * Accepts a bare host, a host with a port, or a bracketed v6 literal, since
 * `URL.hostname`, `URL.host` and a hand-written string are all easy to have
 * lying around and disagreeing. Anything it cannot parse is refused: this is a
 * filter on attacker-influenced input, so ambiguity must fail closed (R1).
 */
export function isPubliclyFetchableHost(host: string): boolean {
  let value = host.trim().toLowerCase();
  if (!value) return false;
  // `URL.hostname` keeps IPv6 literals bracketed; a bracketed host must be
  // bracketed on both sides or it is malformed.
  if (value.startsWith("[")) {
    if (!value.endsWith("]")) return false;
    value = value.slice(1, -1);
  }
  let colons = (value.match(/:/g) ?? []).length;
  // Exactly one colon can only be `host:port` — an IPv6 literal always has at
  // least two. Strip the port before anything else, so `8.8.8.8:443` and
  // `[::1]:6379` are judged on the host and nothing else. The port must never
  // change the verdict: the gap this closes was literally `localhost:6379`.
  if (colons === 1) {
    const idx = value.lastIndexOf(":");
    if (!/^\d*$/.test(value.slice(idx + 1))) return false;
    value = value.slice(0, idx);
    colons = 0;
  }
  if (colons === 0) {
    // The root label is optional (`localhost.` is the same host).
    while (value.endsWith(".")) value = value.slice(0, -1);
    if (!value) return false;
    // Run it through the URL parser so the decimal/octal/hex spellings of an
    // IPv4 address (`http://2130706433/`, `0x7f.0.0.1`, `127.1`, `0177.0.0.1`)
    // collapse to the dotted quad the fetch will actually dial. Without this,
    // every one of those is an opaque hostname and would sail through.
    let canonical: string;
    try {
      canonical = new URL(`http://${value}`).hostname;
    } catch {
      return false;
    }
    const v4 = parseIPv4(canonical);
    if (v4) return !isBlockedIPv4(v4[0], v4[1]);
    return canonical !== "localhost" && !canonical.endsWith(".localhost");
  }
  const groups = parseIPv6(value);
  if (!groups) return false;
  return !isBlockedIPv6(groups);
}

/** True when a URL is both http(s) — see `isHttpUrl` — and pointed at a host
    this server is willing to dial. One call so no caller can forget the
    second half; the scheme check alone is what the SSRF gap looked like. */
export function isFetchableImageUrl(value: string): boolean {
  if (!isHttpUrl(value)) return false;
  try {
    return isPubliclyFetchableHost(new URL(value).hostname);
  } catch {
    return false;
  }
}

/** Redirect hops allowed before giving up. Slack avatars arrive via Cachet's
    `/r` form (one hop) and GitHub's are usually direct, so this is generous
    rather than tight — but it is a bound, because an unbounded manual loop is
    its own bug: a redirect cycle would spin until the timeout while holding a
    rate-limit slot. */
export const AVATAR_MAX_REDIRECTS = 4;

// Exactly the statuses that carry a `Location` we are meant to re-request. Not
// "any 3xx": 304 (Not Modified) has no body to fetch and 300/305 are proxies
// misbehaving, so neither should be chased. Both fall through to the caller's
// `!res.ok` handling, which turns them into the same 404 as any other dead
// upstream.
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface UpstreamImageOptions {
  /** Injected by tests. Defaults to the platform `fetch`. */
  fetchImpl?: typeof fetch;
  maxRedirects?: number;
  timeoutMs?: number;
}

/**
 * Fetch an image, re-running the host check on every redirect hop.
 *
 * Redirects are followed by hand rather than handed to the fetch
 * implementation. `redirect: "follow"` gives the runtime carte blanche to chase
 * a `Location` to ANY host, so a perfectly public first hop could 302 to
 * `http://169.254.169.254/` and the metadata request would still be made — the
 * host check would have run on the wrong URL, which is the same gap one hop
 * later. Following manually means every hop is judged by the same predicate as
 * hop 0, including hop 0 itself: nothing here is trusted merely for having come
 * out of our own database.
 *
 * Returns `null` when a hop lands somewhere we refuse to dial, or when a
 * `Location` cannot be resolved to an http(s) URL. Network failures are
 * *thrown* rather than swallowed, so the caller can still answer 502 for an
 * upstream that is down and 404 for one that is not ours to reach.
 */
export async function fetchPublicImage(
  startUrl: string,
  {
    fetchImpl = fetch,
    maxRedirects = AVATAR_MAX_REDIRECTS,
    timeoutMs = 6000,
  }: UpstreamImageOptions = {},
): Promise<Response | null> {
  let target = startUrl;
  // One deadline for the whole chain rather than one per hop, so the total
  // wall-clock budget is the same as a single unfollowed fetch.
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isFetchableImageUrl(target)) return null;
    const res = await fetchImpl(target, {
      redirect: "manual",
      signal,
      headers: { accept: "image/*" },
    });
    const location = res.headers.get("location");
    if (hop === maxRedirects || !REDIRECT_STATUSES.has(res.status) || !location) {
      return res;
    }
    const next = resolveRedirect(location, target);
    // Release the socket rather than leaving the body to the GC.
    await res.body?.cancel();
    if (!next) return null;
    target = next;
  }
  return null;
}

/** Resolve a `Location` against the URL that sent it. A relative one is normal
    and must keep working; one resolving to a non-http(s) scheme is refused
    rather than followed. */
function resolveRedirect(location: string, base: string): string | null {
  try {
    const resolved = new URL(location, base).toString();
    return isHttpUrl(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

/**
 * Cache-buster derived from the upstream URL. Both Slack avatars (a redirect
 * off Cachet) and OAuth photos can change without the URL changing, so
 * immutability is only safe when it is scoped to a specific source: once the
 * source changes the revision changes with it, which is what makes the
 * year-long `Cache-Control` on /api/avatar correct rather than a lie.
 */
export function avatarRevision(source: string): string {
  return createHash("sha1").update(source).digest("hex").slice(0, 10);
}

/**
 * Same-origin avatar URL. Upstream avatars arrive with cache headers that force
 * a revalidation on every hard reload (and Slack's own CDN is a second DNS +
 * TLS + redirect hop for the Cachet form), so every leaderboard paint paid for
 * twenty of them. Serving them ourselves means the browser keeps the bytes and
 * a hard reload paints from the HTTP cache, and it keeps the picture inside
 * the app's own CSP `img-src 'self'`.
 */
export function avatarProxyUrl(userId: string, source: string): string {
  return `/api/avatar/${encodeURIComponent(userId)}/${avatarRevision(source)}`;
}