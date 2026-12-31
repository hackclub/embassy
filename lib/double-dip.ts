import { redis } from "@/lib/redis";
import { BRAND } from "@/lib/brand";

const ENDPOINT = "https://ships.hackclub.com/api/v1/ysws_entries";
const CACHE_KEY = "ysws:entries:v1";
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

// on these hosts the path is the same for every project and the query says which one it is
const identifyingParams = new Map([
  ["marketplace.visualstudio.com", "itemName"],
  ["play.google.com", "id"],
  ["youtube.com", "v"],
  ["www.youtube.com", "v"],
  ["m.youtube.com", "v"],
  ["discord.com", "client_id"],
  ["hackclub.slack.com", "app"],
  ["sprig.hackclub.com", "raw"],
]);

// a channel link names a place many projects share, never one project
const sharedPlaceHosts = new Set(["app.slack.com"]);

export function normaliseRepoUrl(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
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
  const host = url.host.toLowerCase();
  if (sharedPlaceHosts.has(host)) return null;
  const param = identifyingParams.get(host);
  const value = param ? url.searchParams.get(param) : null;
  const query = value ? `?${param}=${value}` : "";
  return `${host}${path}${query}`.toLowerCase();
}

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

export async function loadYswsEntries(): Promise<YswsEntry[]> {
  try {
    const cached = await redis.get(CACHE_KEY);
    if (cached) {
      const parsed: unknown = JSON.parse(cached);
      if (Array.isArray(parsed)) return toEntries(parsed);
    }
  } catch {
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
    }
    return entries;
  } catch {
    return [];
  }
}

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

export function isEmbassyEntry(ysws: string | null): boolean {
  return ysws?.trim().toLowerCase() === BRAND.toLowerCase();
}
