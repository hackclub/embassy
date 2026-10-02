import { redis } from "@/lib/redis";

// Looks for a repo already approved under another programme in the YSWS feed.
// Matches code_url/demo_url only; github_username would flag most returning
// makers. Recorded, never used to block.

const ENDPOINT = "https://ships.hackclub.com/api/v1/ysws_entries";
const CACHE_KEY = "ysws:entries:v1";
// The feed is ~5.5MB, so it is cached.
const CACHE_TTL_SECONDS = 60 * 60 * 12;
const FETCH_TIMEOUT_MS = 10_000;

export type YswsEntry = {
  id: string;
  ysws: string | null;
  approved_at: number | null;
  code_url: string | null;
  demo_url: string | null;
  github_username: string | null;
  hours: number | null;
};

export type DoubleDipMatch = {
  ysws: string | null;
  codeUrl: string | null;
  demoUrl: string | null;
  matchedOn: "code_url" | "demo_url";
  approvedAt: number | null;
};

/** Lowercase host and path, no scheme, no trailing slash, no `.git`. */
export function normaliseRepoUrl(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Tolerate bare "github.com/user/repo" as well as a full URL.
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  let path = url.pathname.replace(/\/+$/, "");
  path = path.replace(/\.git$/i, "");
  if (!path || path === "/") return null;
  return `${url.host.toLowerCase()}${path.toLowerCase()}`;
}

/** Exported for tests: coerces an untrusted feed payload into typed rows. */
export function toEntries(value: unknown): YswsEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (typeof row !== "object" || row === null) return [];
    const r = row as Record<string, unknown>;
    if (typeof r.id !== "string") return [];
    return [
      {
        id: r.id,
        ysws: typeof r.ysws === "string" ? r.ysws : null,
        approved_at:
          typeof r.approved_at === "number" ? r.approved_at : null,
        code_url: typeof r.code_url === "string" ? r.code_url : null,
        demo_url: typeof r.demo_url === "string" ? r.demo_url : null,
        github_username:
          typeof r.github_username === "string" ? r.github_username : null,
        hours: typeof r.hours === "number" ? r.hours : null,
      },
    ];
  });
}

/** Cached feed. Returns [] when the fetch fails — callers treat that as unknown. */
export async function loadYswsEntries(): Promise<YswsEntry[]> {
  try {
    const cached = await redis.get(CACHE_KEY);
    if (cached) {
      const parsed: unknown = JSON.parse(cached);
      if (Array.isArray(parsed)) return toEntries(parsed);
    }
  } catch {
    // Redis down: fall through to a live fetch rather than failing closed.
  }

  try {
    const res = await fetch(ENDPOINT, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data: unknown = await res.json();
    const entries = toEntries(data);
    if (entries.length === 0) return [];
    try {
      await redis.set(CACHE_KEY, JSON.stringify(entries), "EX", CACHE_TTL_SECONDS);
    } catch {
      // Cache write is best-effort.
    }
    return entries;
  } catch {
    return [];
  }
}

/** Approved entries elsewhere sharing a repo URL. [] if the feed is down. */
export async function findDoubleDip(
  urls: { codeUrl?: string | null; demoUrl?: string | null },
): Promise<DoubleDipMatch[]> {
  const wanted = [
    { field: "code_url" as const, raw: urls.codeUrl ?? null },
    { field: "demo_url" as const, raw: urls.demoUrl ?? null },
  ]
    .map((w) => ({ field: w.field, key: normaliseRepoUrl(w.raw) }))
    .filter((w): w is { field: "code_url" | "demo_url"; key: string } =>
      w.key !== null,
    );
  if (wanted.length === 0) return [];

  const entries = await loadYswsEntries();
  if (entries.length === 0) return [];

  const matches = new Map<string, DoubleDipMatch>();
  for (const entry of entries) {
    for (const { field, key } of wanted) {
      if (matches.has(key)) continue;
      const candidate = normaliseRepoUrl(
        field === "code_url" ? entry.code_url : entry.demo_url,
      );
      if (candidate !== key) continue;
      matches.set(key, {
        ysws: entry.ysws,
        codeUrl: entry.code_url,
        demoUrl: entry.demo_url,
        matchedOn: field,
        approvedAt: entry.approved_at,
      });
    }
  }
  return [...matches.values()];
}