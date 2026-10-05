import { createHash } from "node:crypto";
import { slackAvatarUrl } from "@/lib/slack-avatar";

export function resolveAvatarSource(user: {
  image: string | null;
  slackId: string | null;
}): string | null {
  return user.image ?? slackAvatarUrl(user.slackId);
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

const BLOCKED_V4: ReadonlyArray<readonly [number, number | null, number | null]> = [
  [0, null, null],
  [10, null, null],
  [172, 16, 31],
  [192, 168, 168],
  [100, 64, 127],
  [127, null, null],
  [169, 254, 254],
];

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
    if (lo === null || (b >= lo && b <= hi!)) return true;
  }
  return a >= 224;
}

function parseIPv6(host: string): number[] | null {
  if (!host.includes(":")) return null;
  let text = host;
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
  const fill = 8 - head.length - tail.length;
  if (fill < 1) return null;
  return [...head, ...new Array<number>(fill).fill(0), ...tail];
}

function isBlockedIPv6(groups: number[]): boolean {
  if (groups.length !== 8) return true;
  const [g0, g1, g2, g3, g4, g5, g6] = groups as [
    number, number, number, number, number, number, number, number,
  ];
  const zero96 = [g0, g1, g2, g3, g4, g5].every((g) => g === 0);
  const mapped = [g0, g1, g2, g3, g4].every((g) => g === 0) && g5 === 0xffff;
  if (zero96 || mapped) return isBlockedIPv4(g6 >> 8, g6 & 0xff);
  if ((g0 & 0xfe00) === 0xfc00) return true;
  if ((g0 & 0xffc0) === 0xfe80) return true;
  if ((g0 & 0xff00) === 0xff00) return true;
  return false;
}

export function isPubliclyFetchableHost(host: string): boolean {
  let value = host.trim().toLowerCase();
  if (!value) return false;
  if (value.startsWith("[")) {
    if (!value.endsWith("]")) return false;
    value = value.slice(1, -1);
  }
  let colons = (value.match(/:/g) ?? []).length;
  if (colons === 1) {
    const idx = value.lastIndexOf(":");
    if (!/^\d*$/.test(value.slice(idx + 1))) return false;
    value = value.slice(0, idx);
    colons = 0;
  }
  if (colons === 0) {
    while (value.endsWith(".")) value = value.slice(0, -1);
    if (!value) return false;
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

export function isFetchableImageUrl(value: string): boolean {
  if (!isHttpUrl(value)) return false;
  try {
    return isPubliclyFetchableHost(new URL(value).hostname);
  } catch {
    return false;
  }
}

export const AVATAR_MAX_REDIRECTS = 4;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface UpstreamImageOptions {
  fetchImpl?: typeof fetch;
  maxRedirects?: number;
  timeoutMs?: number;
}

export async function fetchPublicImage(
  startUrl: string,
  {
    fetchImpl = fetch,
    maxRedirects = AVATAR_MAX_REDIRECTS,
    timeoutMs = 6000,
  }: UpstreamImageOptions = {},
): Promise<Response | null> {
  let target = startUrl;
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
    await res.body?.cancel();
    if (!next) return null;
    target = next;
  }
  return null;
}

function resolveRedirect(location: string, base: string): string | null {
  try {
    const resolved = new URL(location, base).toString();
    return isHttpUrl(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

export function avatarRevision(source: string): string {
  return createHash("sha1").update(source).digest("hex").slice(0, 10);
}

export function avatarProxyUrl(userId: string, source: string): string {
  return `/api/avatar/${encodeURIComponent(userId)}/${avatarRevision(source)}`;
}