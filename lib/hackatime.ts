import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isBypassUser } from "@/lib/bypass";
import { encryptPII, decryptPII } from "@/lib/encryption";
import { redis } from "@/lib/redis";
import { auditLog } from "@/lib/audit";
import { getClientInfo } from "@/lib/request-id";
import { createLogger } from "@/lib/logger";
import { fetchWithTimeout, AUTH_TIMEOUT_MS } from "@/lib/http";
import { getBaseUrl } from "@/lib/base-url";

const HACKATIME = {
  authorizeUrl: "https://hackatime.hackclub.com/oauth/authorize",
  tokenUrl: "https://hackatime.hackclub.com/oauth/token",
  meUrl: "https://hackatime.hackclub.com/api/v1/authenticated/me",
  hoursUrl: "https://hackatime.hackclub.com/api/v1/authenticated/hours",
  projectsUrl: "https://hackatime.hackclub.com/api/v1/authenticated/projects",
  statsUrl: "https://hackatime.hackclub.com/api/v1/users/{username}/stats",
  projectDetailsUrl:
    "https://hackatime.hackclub.com/api/v1/users/{username}/projects/details",
} as const;

export const HACKATIME_STATE_COOKIE = "hackatime_oauth_state";

export function stateCookieName(): string {
  return getBaseUrl().startsWith("https://")
    ? `__Host-${HACKATIME_STATE_COOKIE}`
    : HACKATIME_STATE_COOKIE;
}

const oauthLogger = createLogger({ component: "oauth-link" });

export function newOAuthState(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

const STATE_HEX_RE = /^[0-9a-f]{64}$/;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function bindStateToUser(userId: string, state: string): string {
  return `${userId}.${state}`;
}

export function readBoundState(
  raw: string | undefined | null,
): { userId: string; state: string } | null {
  if (!raw) return null;
  const sep = raw.indexOf(".");
  if (sep <= 0 || sep !== raw.lastIndexOf(".")) return null;
  const userId = raw.slice(0, sep);
  const state = raw.slice(sep + 1);
  if (!USER_ID_RE.test(userId) || !STATE_HEX_RE.test(state)) return null;
  return { userId, state };
}

export async function logLinkRejection(params: {
  provider: string;
  userId: string | null;
  reason: string;
  request?: Request;
}): Promise<void> {
  const { ip, userAgent } = await getClientInfo(params.request);
  oauthLogger.warn(
    {
      provider: params.provider,
      reason: params.reason,
      userId: params.userId ?? undefined,
      ip,
      userAgent,
    },
    "oauth_link_rejected",
  );
  try {
    await auditLog({
      entityType: "User",
      entityId: params.userId ?? "unknown",
      action: "IDENTITY_LINK_REJECTED",
      actor: params.userId ?? "anonymous",
      actorType: params.userId ? "RECIPIENT" : "SYSTEM",
      afterValue: { provider: params.provider, reason: params.reason },
      description: `${params.provider} link rejected (${params.reason})`,
    });
  } catch {}
}

export async function logLinkEvent(params: {
  action: string;
  userId: string;
  provider: string;
  accountId: string | null;
}): Promise<void> {
  try {
    await auditLog({
      entityType: "User",
      entityId: params.userId,
      action: params.action,
      actor: params.userId,
      actorType: "RECIPIENT",
      afterValue: { provider: params.provider, accountId: params.accountId },
      description:
        params.action === "IDENTITY_LINKED"
          ? `${params.provider} account linked`
          : `${params.provider} account unlinked`,
    });
  } catch {}
}

export type HackatimeMe = {
  id: number;
  emails: string[];
  slack_id?: string;
  github_username?: string;
};

export function isHackatimeConfigured(): boolean {
  const id = process.env.AUTH_HACKATIME_CLIENT_ID ?? "";
  const secret = process.env.AUTH_HACKATIME_CLIENT_SECRET ?? "";
  const placeholder = (v: string) =>
    !v || v.trim().toLowerCase() === "placeholder";
  return !placeholder(id) && !placeholder(secret);
}

export { getBaseUrl };

export function getRedirectUri(origin?: string): string {
  return `${getBaseUrl(origin)}/api/hackatime/callback`;
}

export function buildAuthorizeUrl(state: string, origin?: string): string {
  const url = new URL(HACKATIME.authorizeUrl);
  url.searchParams.set("client_id", process.env.AUTH_HACKATIME_CLIENT_ID ?? "");
  url.searchParams.set("redirect_uri", getRedirectUri(origin));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "profile read");
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeCodeForToken(
  code: string,
  origin?: string,
): Promise<{ access_token: string } | null> {
  try {
    const res = await fetchWithTimeout(HACKATIME.tokenUrl, {
      timeoutMs: AUTH_TIMEOUT_MS,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.AUTH_HACKATIME_CLIENT_ID ?? "",
        client_secret: process.env.AUTH_HACKATIME_CLIENT_SECRET ?? "",
        code,
        redirect_uri: getRedirectUri(origin),
        grant_type: "authorization_code",
      }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: unknown };
    if (typeof data.access_token !== "string" || !data.access_token)
      return null;
    return { access_token: data.access_token };
  } catch {
    return null;
  }
}

export async function fetchMe(token: string): Promise<HackatimeMe | null> {
  try {
    const res = await fetchWithTimeout(HACKATIME.meUrl, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (typeof data.id !== "number") return null;
    return {
      id: data.id,
      emails: Array.isArray(data.emails) ? (data.emails as string[]) : [],
      slack_id: typeof data.slack_id === "string" ? data.slack_id : undefined,
      github_username:
        typeof data.github_username === "string"
          ? data.github_username
          : undefined,
    };
  } catch {
    return null;
  }
}

export async function fetchDayHours(
  token: string,
  date: string,
): Promise<number | null> {
  try {
    const url = `${HACKATIME.hoursUrl}?${new URLSearchParams({
      start_date: date,
      end_date: date,
    })}`;
    const res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { total_seconds?: unknown };
    const seconds = Number(data.total_seconds);
    if (!Number.isFinite(seconds)) return null;
    return seconds;
  } catch {
    return null;
  }
}

const IGNORED_PROJECTS = new Set(["<<LAST_PROJECT>>", "Other"]);

export type HackatimeProjectNamesRead =
  | { kind: "ok"; projects: string[] }
  | { kind: "expired" }
  | { kind: "unavailable" };

export function projectNamesFromRows(rows: HackatimeProjectRow[]): string[] {
  const names = rows
    .filter((p) => !p.archived && typeof p.name === "string")
    .map((p) => (p.name as string).trim())
    .filter((n) => n.length > 0 && !IGNORED_PROJECTS.has(n));
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

export function classifyProjectNamesRead(read: {
  status: number;
  ok: boolean;
  rows: HackatimeProjectRow[] | null;
}): HackatimeProjectNamesRead {
  if (read.status === 401 || read.status === 403) return { kind: "expired" };
  if (!read.ok || read.rows === null) return { kind: "unavailable" };
  return { kind: "ok", projects: projectNamesFromRows(read.rows) };
}

export async function readProjectNames(
  token: string,
): Promise<HackatimeProjectNamesRead> {
  return classifyProjectNamesRead(await fetchProjectRows(token, {}));
}

export type HackatimeRead =
  | {
      kind: "ok";
      seconds: Map<string, number>;
      missing: string[];
      archived: string[];
    }
  | { kind: "expired" }
  | { kind: "unavailable" };

type HackatimeProjectRow = {
  name?: unknown;
  archived?: unknown;
  total_seconds?: unknown;
};

function findProjectRow(
  rows: HackatimeProjectRow[] | undefined,
  name: string,
  opts: { includeArchived?: boolean } = {},
): HackatimeProjectRow | undefined {
  const want = name.trim();
  if (!want) return undefined;
  return rows?.find((p) => {
    if (typeof p.name !== "string") return false;
    if ((p.name as string).trim() !== want) return false;
    if (!opts.includeArchived && p.archived) return false;
    return true;
  });
}

function rowSeconds(row: HackatimeProjectRow): number | null {
  const v = row.total_seconds;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)))
    return Number(v);
  return 0;
}

// hackatime parses both bounds as midnight, so passing the same day twice asks
// for an empty window and every project comes back at zero seconds.
function dayWindowParams(date: string): Record<string, string> {
  return { start_date: date, end_date: `${date}T23:59:59Z` };
}

async function fetchProjectRows(
  token: string,
  params: Record<string, string>,
): Promise<{
  status: number;
  ok: boolean;
  rows: HackatimeProjectRow[] | null;
}> {
  const url = new URL(HACKATIME.projectsUrl);
  for (const [paramName, paramValue] of Object.entries(params)) {
    url.searchParams.set(paramName, paramValue);
  }
  // status 0 means no response at all (timeout, dns, reset); callers treat
  // every non-401/403 failure as null anyway, so don't throw at the route.
  try {
    const res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return { status: res.status, ok: false, rows: null };
    const data = (await res.json()) as { projects?: unknown };
    if (!Array.isArray(data.projects))
      return { status: res.status, ok: true, rows: null };
    return {
      status: res.status,
      ok: true,
      rows: data.projects as HackatimeProjectRow[],
    };
  } catch {
    return { status: 0, ok: false, rows: null };
  }
}

export function sumClaimedSeconds(
  rows: HackatimeProjectRow[],
  claimedNames: readonly string[],
): number {
  const wanted = new Set(
    claimedNames.map((name) => name.trim().toLowerCase()).filter(Boolean),
  );
  if (wanted.size === 0) return 0;
  let total = 0;
  for (const row of rows) {
    if (typeof row.name !== "string") continue;
    if (row.archived) continue;
    if (!wanted.has(row.name.trim().toLowerCase())) continue;
    const seconds = rowSeconds(row);
    if (seconds !== null) total += seconds;
  }
  return total;
}

export function sumArchivedSeconds(
  rows: HackatimeProjectRow[],
  names: readonly string[],
): number {
  const archived = rows.filter((row) => row.archived);
  return sumClaimedSeconds(
    archived.map((row) => ({ ...row, archived: false })),
    names,
  );
}

// in-process per (user, day, claimed names): dedupes the 30s browser polls so
// parallel tabs share one Hackatime read, and serves the last good read when
// the live fetch is momentarily unavailable instead of a bare 0
const CLAIMED_SECONDS_CACHE_TTL_MS = 15_000;

type ClaimedSecondsCacheEntry = { value: number; fetchedAt: number };

const claimedSecondsCache = new Map<string, ClaimedSecondsCacheEntry>();
const claimedSecondsInFlight = new Map<string, Promise<number | null>>();

export function claimedSecondsCacheKey(
  userId: string,
  date: string,
  claimedNames: readonly string[],
): string {
  return [
    userId,
    date,
    [...new Set(claimedNames.map((name) => name.trim().toLowerCase()))]
      .sort()
      .join("|"),
  ].join(":");
}

export async function fetchClaimedDaySecondsCached(
  token: string,
  userId: string,
  claimedNames: readonly string[],
  date: string,
  clock: () => number = Date.now,
): Promise<number | null> {
  const wanted = claimedNames.map((name) => name.trim()).filter(Boolean);
  if (wanted.length === 0) return 0;

  const key = claimedSecondsCacheKey(userId, date, claimedNames);
  const cached = claimedSecondsCache.get(key);
  const now = clock();
  if (cached && now - cached.fetchedAt < CLAIMED_SECONDS_CACHE_TTL_MS) {
    return cached.value;
  }

  const inFlight = claimedSecondsInFlight.get(key);
  if (inFlight) {
    const seconds = await inFlight;
    return seconds !== null ? seconds : (cached?.value ?? null);
  }

  const read = fetchProjectRows(token, dayWindowParams(date))
    .then((result): number | null => {
      if (result.status === 401 || result.status === 403) return null;
      if (!result.ok || result.rows === null) return null;
      return sumClaimedSeconds(result.rows, claimedNames);
    })
    .catch((): number | null => null);
  claimedSecondsInFlight.set(key, read);
  try {
    const seconds = await read;
    if (seconds !== null) {
      claimedSecondsCache.set(key, { value: seconds, fetchedAt: now });
      return seconds;
    }
    return cached?.value ?? null;
  } finally {
    claimedSecondsInFlight.delete(key);
  }
}

export async function fetchClaimedDaySeconds(
  token: string,
  claimedNames: readonly string[],
  date: string,
): Promise<number | null> {
  const wanted = claimedNames
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  if (wanted.length === 0) return 0;
  const read = await fetchProjectRows(token, dayWindowParams(date));
  if (read.status === 401 || read.status === 403) return null;
  if (!read.ok || read.rows === null) return null;
  return sumClaimedSeconds(read.rows, claimedNames);
}

export async function readTrackedTime(
  token: string,
  hackatimeProjects: string[],
  startDate?: string,
  { secondsOnly = false }: { secondsOnly?: boolean } = {},
): Promise<HackatimeRead> {
  try {
    const filtered = await fetchProjectRows(
      token,
      startDate ? { start: startDate, start_date: startDate } : {},
    );

    if (filtered.status === 401 || filtered.status === 403)
      return { kind: "expired" };
    if (!filtered.ok || filtered.rows === null) return { kind: "unavailable" };
    const data = { projects: filtered.rows };

    const hrs = new Map<string, number>();
    const candidates: string[] = [];

    hackatimeProjects.forEach((n: string) => {
      const project = findProjectRow(data.projects, n);
      if (project) {
        const secs = rowSeconds(project);
        if (secs !== null) hrs.set(n, secs);
        else candidates.push(n);
      } else candidates.push(n);
    });

    // telling missing and archived names apart costs a second call, and counts the same either way
    if (candidates.length === 0 || !startDate || secondsOnly) {
      return { kind: "ok", seconds: hrs, missing: candidates, archived: [] };
    }

    let unfiltered: {
      status: number;
      ok: boolean;
      rows: HackatimeProjectRow[] | null;
    };
    try {
      unfiltered = await fetchProjectRows(token, {});
    } catch {
      return { kind: "unavailable" };
    }
    if (!unfiltered.ok || unfiltered.rows === null) {
      return { kind: "unavailable" };
    }

    const missing: string[] = [];
    const archived: string[] = [];
    for (const n of candidates) {
      if (findProjectRow(unfiltered.rows, n)) hrs.set(n, 0);
      else if (findProjectRow(unfiltered.rows, n, { includeArchived: true }))
        archived.push(n);
      else missing.push(n);
    }

    // Remove candidates that were found in unfiltered from the missing list
    const foundInUnfiltered = new Set(
      candidates.filter((n) => findProjectRow(unfiltered.rows as HackatimeProjectRow[] | undefined, n))
    );
    const filteredMissing = missing.filter((n) => !foundInUnfiltered.has(n));

    return { kind: "ok", seconds: hrs, missing: filteredMissing, archived };
  } catch {
    return { kind: "unavailable" };
  }
}

export async function fetchTrackedTime(
  token: string,
  hackatimeProjects: string[],
  startDate?: string,
): Promise<Map<string, number> | null> {
  const read = await readTrackedTime(token, hackatimeProjects, startDate);
  return read.kind === "ok" ? read.seconds : null;
}

export type HackatimeProjectRange = { first: string; last: string };

export type HackatimeProjectRanges =
  | { ok: true; ranges: Map<string, HackatimeProjectRange> }
  | { ok: false; error: string; found?: Map<string, HackatimeProjectRange> };

const ISO_8601_UTC =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function startOfUtcDay(value: string): string | null {
  const trimmed = value.trim();
  const candidate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T00:00:00Z`
    : trimmed;
  const parsed = Date.parse(candidate);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function heartbeatProblem(value: unknown): string {
  if (value === null || value === undefined) return "Hackatime sent null";
  if (typeof value !== "string") {
    return `Hackatime sent ${JSON.stringify(value)}, which is not a date string`;
  }
  return `Hackatime sent "${value}", which is not a UTC ISO 8601 timestamp`;
}

export async function fetchProjectDateRanges(
  token: string,
  hackatimeUid: string,
  projects: string[],
  startDate: string,
  now: Date = new Date(),
): Promise<HackatimeProjectRanges> {
  const names = [...new Set(projects.map((n) => n.trim()).filter(Boolean))];
  if (names.length === 0) return { ok: true, ranges: new Map() };

  const endpoint = HACKATIME.projectDetailsUrl.replace(
    "{username}",
    encodeURIComponent(hackatimeUid),
  );
  const start = startOfUtcDay(startDate);
  if (!start) {
    return {
      ok: false,
      error:
        `The Hackatime tracking start date on this submission is "${startDate}", which is not a ` +
        `date, so GET ${endpoint} cannot be asked for per-project ranges. Put a real ` +
        `YYYY-MM-DD date on the submission's Hackatime source and re-run the push.`,
    };
  }

  const url = new URL(endpoint);
  url.searchParams.set("projects", names.join(","));
  url.searchParams.set("start", start);
  url.searchParams.set("end", now.toISOString());

  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  } catch (error) {
    return {
      ok: false,
      error:
        `GET ${endpoint} could not be reached (${errorMessage(error)}), so no per-project ` +
        `date range was read and none was guessed.`,
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      error:
        `GET ${endpoint} answered ${res.status}, so no per-project date range was read. ` +
        `A 404 here usually means the uid on this submission is not the maker's Hackatime ` +
        `id, and a 401 means the stored token no longer works.`,
    };
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return {
      ok: false,
      error:
        `GET ${endpoint} answered 200 with a body that is not JSON, so no date range was ` +
        `read from it.`,
    };
  }

  const listed =
    data && typeof data === "object"
      ? (data as { projects?: unknown }).projects
      : undefined;
  if (!Array.isArray(listed)) {
    return {
      ok: false,
      error:
        `GET ${endpoint} answered 200 with a body this code does not recognise (expected an ` +
        `object with a projects array, got ${Array.isArray(listed) ? "an array" : typeof listed}). ` +
        `No date was guessed from it.`,
    };
  }

  const ranges = new Map<string, HackatimeProjectRange>();
  const gaps: string[] = [];
  for (const name of names) {
    const entry = listed.find(
      (item) =>
        Boolean(item) &&
        typeof item === "object" &&
        (item as { name?: unknown }).name === name,
    ) as Record<string, unknown> | undefined;
    if (!entry) {
      gaps.push(`"${name}" was not in the response`);
      continue;
    }
    const first = entry.first_heartbeat;
    const last = entry.last_heartbeat;
    if (typeof first !== "string" || !ISO_8601_UTC.test(first)) {
      gaps.push(
        `"${name}" has no usable first_heartbeat: ${heartbeatProblem(first)}`,
      );
      continue;
    }
    if (typeof last !== "string" || !ISO_8601_UTC.test(last)) {
      gaps.push(
        `"${name}" has no usable last_heartbeat: ${heartbeatProblem(last)}`,
      );
      continue;
    }
    ranges.set(name, { first, last });
  }

  if (gaps.length > 0) {
    return {
      ok: false,
      found: ranges,
      error:
        `GET ${endpoint} returned no usable date range for ${gaps.length} of the ${names.length} ` +
        `claimed project(s): ${gaps.join("; ")}. A project missing from the response has no ` +
        `heartbeat in the queried window: it may be archived, spelled differently, renamed, ` +
        `or new enough that Hackatime has not reported it yet.`,
    };
  }

  return { ok: true, ranges };
}

export class HackatimeAlreadyLinkedException extends Error {
  constructor() {
    super("This Hackatime account is already linked to another user");
    this.name = "HackatimeAlreadyLinkedException";
  }
}

export async function linkUser(
  userId: string,
  hackatimeUid: string,
  token: { access_token: string },
  githubUsername?: string | null,
): Promise<void> {
  const accessToken = await encryptPII(token.access_token);
  await prisma.$transaction(async (tx) => {
    const existing = await tx.account.findUnique({
      where: {
        provider_providerAccountId: {
          provider: "hackatime",
          providerAccountId: hackatimeUid,
        },
      },
    });
    const existingUser = await tx.user.findFirst({
      where: { hackatimeUid },
      select: { id: true },
    });
    if (
      (existing && existing.userId !== userId) ||
      (existingUser && existingUser.id !== userId)
    ) {
      throw new HackatimeAlreadyLinkedException();
    }
    await tx.account.upsert({
      where: {
        provider_providerAccountId: {
          provider: "hackatime",
          providerAccountId: hackatimeUid,
        },
      },
      update: {
        userId,
        type: "oauth",
        access_token: accessToken,
        token_type: "Bearer",
        scope: "profile read",
      },
      create: {
        userId,
        type: "oauth",
        provider: "hackatime",
        providerAccountId: hackatimeUid,
        access_token: accessToken,
        token_type: "Bearer",
        scope: "profile read",
      },
    });
    await tx.user.update({
      where: { id: userId },
      data: {
        hackatimeUid,
        hackatimeLinkedAt: new Date(),
        hackatimeTokenEncrypted: accessToken,
        hackatimeGithubUsername: githubUsername ?? null,
      },
    });
  });
  await logLinkEvent({
    action: "IDENTITY_LINKED",
    userId,
    provider: "hackatime",
    accountId: hackatimeUid,
  });
}

export async function getLinkedAccount(
  userId: string,
): Promise<{ hackatimeUid: string; accessToken: string } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { hackatimeUid: true, hackatimeTokenEncrypted: true },
  });
  if (!user?.hackatimeUid) return null;

  const account = await prisma.account.findUnique({
    where: {
      provider_providerAccountId: {
        provider: "hackatime",
        providerAccountId: user.hackatimeUid,
      },
    },
  });

  const stored = user.hackatimeTokenEncrypted || account?.access_token || null;
  if (!stored) return null;

  let accessToken: string;
  try {
    const plain = await decryptPII(stored);
    accessToken = plain || stored;
  } catch {
    return null;
  }
  if (!accessToken) return null;
  return { hackatimeUid: user.hackatimeUid, accessToken };
}

export async function unlinkUser(userId: string): Promise<void> {
  await prisma.$transaction([
    prisma.account.deleteMany({ where: { userId, provider: "hackatime" } }),
    prisma.user.update({
      where: { id: userId },
      data: {
        hackatimeUid: null,
        hackatimeLinkedAt: null,
        hackatimeTokenEncrypted: null,
      },
    }),
  ]);
  await logLinkEvent({
    action: "IDENTITY_UNLINKED",
    userId,
    provider: "hackatime",
    accountId: null,
  });
}

export type ProjectStat = { totalSeconds: number; topLanguage: string };

export async function getProjectStatsMap(
  hackatimeUid: string,
  token: string,
  hackatimeProjects: string[],
): Promise<Map<string, ProjectStat> | null> {
  const names = [...new Set(hackatimeProjects.filter(Boolean))];
  if (names.length === 0) return null;
  const results = await Promise.all(
    names.map((name) => getSingleProjectStats(hackatimeUid, token, name)),
  );
  const map = new Map<string, ProjectStat>();
  results.forEach((r, i) => {
    const name = names[i];
    if (r && name) map.set(name, r);
  });
  return map.size > 0 ? map : null;
}

async function getSingleProjectStats(
  hackatimeUid: string,
  token: string,
  project: string,
): Promise<ProjectStat | null> {
  const cacheKey = `hackatime:stat:${hashString(hackatimeUid)}:${hashString(project)}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed.totalSeconds === "number") {
          return {
            totalSeconds: parsed.totalSeconds,
            topLanguage: String(parsed.topLanguage ?? ""),
          };
        }
      } catch {}
    }
  } catch {}

  try {
    const params = new URLSearchParams({
      features: "languages,projects",
      filter_by_project: project,
    });
    const url =
      HACKATIME.statsUrl.replace(
        "{username}",
        encodeURIComponent(hackatimeUid),
      ) + `?${params.toString()}`;
    const res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      timeoutMs: 4000,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    const summary = ((json.data as Record<string, unknown>) ?? json) as Record<
      string,
      unknown
    >;

    const projects = Array.isArray(summary.projects)
      ? (summary.projects as Array<Record<string, unknown>>)
      : [];
    const entry = projects.find((p) => {
      if (p.archived) return false;
      if (typeof p.name !== "string") return false;
      return (p.name as string).trim() === project.trim();
    });
    if (!entry) return null;
    const totalSeconds = rowSeconds(entry as HackatimeProjectRow);
    if (totalSeconds === null) return null;

    const langs = Array.isArray(summary.languages)
      ? (summary.languages as Array<Record<string, unknown>>)
          .filter(
            (l) =>
              typeof l.name === "string" && typeof l.total_seconds === "number",
          )
          .sort(
            (a, b) => (b.total_seconds as number) - (a.total_seconds as number),
          )
      : [];
    const topLanguage = (langs[0]?.name as string) ?? "";

    const result: ProjectStat = { totalSeconds, topLanguage };
    try {
      await redis.set(cacheKey, JSON.stringify(result), "EX", 300);
    } catch {}
    return result;
  } catch {
    return null;
  }
}

function hashString(s: string): string {
  return createHash("sha256").update(s).digest("hex").slice(0, 32);
}

export async function getProjectHackatimeHours(
  userId: string,
  projectName: string,
  startDate: string,
): Promise<number | null> {
  if (!projectName) return null;
  if (isBypassUser(userId) && process.env.ADMIN_BYPASS_HOURS) {
    const hours = Number(process.env.ADMIN_BYPASS_HOURS);
    return Number.isFinite(hours) ? hours : null;
  }
  try {
    const linked = await getLinkedAccount(userId);
    if (!linked) return null;
    const map = await fetchTrackedTime(
      linked.accessToken,
      [projectName],
      startDate,
    );
    if (!map) return null;
    const seconds = map.get(projectName) ?? 0;
    return Math.round((seconds / 3600) * 100) / 100;
  } catch {
    return null;
  }
}

export type HackatimeDayRead =
  | { kind: "ok"; seconds: number }
  | { kind: "expired" }
  | { kind: "unavailable" };

export async function readProjectDaySeconds(
  token: string,
  projectName: string,
  date: string,
): Promise<HackatimeDayRead> {
  const read = await fetchProjectRows(token, dayWindowParams(date));
  if (read.status === 401 || read.status === 403) return { kind: "expired" };
  if (!read.ok || read.rows === null) return { kind: "unavailable" };
  return { kind: "ok", seconds: sumClaimedSeconds(read.rows, [projectName]) };
}

export type HackatimeWindowRead =
  | { kind: "ok"; rows: HackatimeProjectRow[] }
  | { kind: "expired" }
  | { kind: "unavailable" };

// one totals read for the whole window; the rows carry every project, so callers pick theirs
export async function readWindowProjectRows(
  token: string,
  start: string,
  end: string,
  { includeArchived = false }: { includeArchived?: boolean } = {},
): Promise<HackatimeWindowRead> {
  const read = await fetchProjectRows(token, {
    start_date: start,
    end_date: `${end}T23:59:59Z`,
    ...(includeArchived ? { include_archived: "true" } : {}),
  });
  if (read.status === 401 || read.status === 403) return { kind: "expired" };
  if (!read.ok || read.rows === null) return { kind: "unavailable" };
  return { kind: "ok", rows: read.rows };
}
