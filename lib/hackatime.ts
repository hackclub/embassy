import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isBypassUser } from "@/lib/bypass";
import { encryptPII, decryptPII } from "@/lib/encryption";
import { redis } from "@/lib/redis";
import { auditLog } from "@/lib/audit";
import { getClientInfo } from "@/lib/request-id";
import { createLogger } from "@/lib/logger";
import { fetchWithTimeout, AUTH_TIMEOUT_MS } from "@/lib/http";

const HACKATIME = {
  authorizeUrl: "https://hackatime.hackclub.com/oauth/authorize",
  tokenUrl: "https://hackatime.hackclub.com/oauth/token",
  meUrl: "https://hackatime.hackclub.com/api/v1/authenticated/me",
  hoursUrl: "https://hackatime.hackclub.com/api/v1/authenticated/hours",
  projectsUrl: "https://hackatime.hackclub.com/api/v1/authenticated/projects",
  statsUrl: "https://hackatime.hackclub.com/api/v1/users/{username}/stats",
} as const;

export const HACKATIME_STATE_COOKIE = "hackatime_oauth_state";

export function stateCookieName(): string {
  return getBaseUrl().startsWith("https://")
    ? `__Host-${HACKATIME_STATE_COOKIE}`
    : HACKATIME_STATE_COOKIE;
}

const oauthLogger = createLogger({ component: "oauth-link" });

// --- OAuth state <-> user binding ----------------------------------------
//
// Shared with the Lapse flow (lib/lapse.ts re-exports these).

/** 32 CSPRNG bytes, hex. This exact value is what goes to the provider. */
export function newOAuthState(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

// `state` is 64 lowercase hex chars; a user id is a cuid. Neither can contain
// the separator, so `<userId>.<state>` round-trips unambiguously.
const STATE_HEX_RE = /^[0-9a-f]{64}$/;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The state cookie holds `<userId>.<state>`; only the bare `state` goes to the
 * provider, so the binding never leaves this origin.
 *
 * Why: the state cookie has its own 10 minute TTL and is *not* tied to the
 * session that created it. On a shared browser, maker A can start a link flow,
 * abandon it, log out, and let maker B sign in — A's provider redirect then
 * lands while B is authenticated and resolves `getCurrentUser()` to B, binding
 * A's third-party identity to B's account. Verifying the embedded user id
 * against the current session user makes the abandoned cookie inert for anyone
 * but the maker who created it.
 */
export function bindStateToUser(userId: string, state: string): string {
  return `${userId}.${state}`;
}

/** Inverse of `bindStateToUser`; null when the cookie is absent or malformed. */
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

/**
 * A callback that refused to link. These status strings go to the browser and
 * are otherwise the only trace of a CSRF'd link attempt or an account-takeover
 * probe, so they are logged at `warn` and persisted. Never pass a token, key or
 * cookie here.
 */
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
  } catch {
    // An audit write must never turn a refused link into a 500.
  }
}

/** Successful link/unlink. No token, cookie or email is recorded. */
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
  } catch {
    // best-effort: never fail a link/unlink over an audit write
  }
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
  const placeholder = (v: string) => !v || v.trim().toLowerCase() === "placeholder";
  return !placeholder(id) && !placeholder(secret);
}

export function getBaseUrl(origin?: string): string {
  const envUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  if (envUrl) {
    try {
      return new URL(envUrl).origin;
    } catch {
      // fall through
    }
  }
  if (origin) {
    try {
      return new URL(origin).origin;
    } catch {
      // fall through
    }
  }
  return "http://localhost:3000";
}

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

export async function fetchProjects(token: string): Promise<string[] | null> {
  try {
    const res = await fetchWithTimeout(HACKATIME.projectsUrl, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      projects?: Array<{ name?: unknown; archived?: unknown }>;
    };
    if (!Array.isArray(data.projects)) return null;
    const names = data.projects
      .filter((p) => !p.archived && typeof p.name === "string")
      .map((p) => (p.name as string).trim())
      .filter((n) => n.length > 0 && !IGNORED_PROJECTS.has(n));
    return [...new Set(names)].sort((a, b) => a.localeCompare(b));
  } catch {
    return null;
  }
}

export async function fetchTrackedTime(
  token: string,
  hackatimeProjects: string[],
  startDate?: string,
): Promise<Map<string, number> | null> {
  try {
    const url = new URL(HACKATIME.projectsUrl);
    if (startDate) url.searchParams.set("start", startDate);
    const res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      projects?: Array<{
        name?: unknown;
        archived?: unknown;
        total_seconds?: unknown;
      }>;
    };
    if (!Array.isArray(data.projects)) return null;

    const hrs = new Map<string, number>();

    hackatimeProjects.forEach((n: string) => {
      const project = data.projects?.find(
        (p) =>
          !p.archived && p.name === n && typeof p.total_seconds === "number",
      );
      hrs.set(n, (project?.total_seconds as number) ?? 0);
    });

    return hrs;
  } catch {
    return null;
  }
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
  /** GitHub handle from the Hackatime profile; null when they have none. */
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
        // Only ever written here, and only when Hackatime actually has one:
        // an absent handle must clear a stale value from a previous link.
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
    // value may be legacy plaintext, decryptPII falls back to raw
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
      } catch {
        // fall through
      }
    }
  } catch {
    // ignore redis errors
  }

  try {
    const params = new URLSearchParams({
      features: "languages,projects",
      filter_by_project: project,
    });
    const url =
      HACKATIME.statsUrl.replace("{username}", encodeURIComponent(hackatimeUid)) +
      `?${params.toString()}`;
    const res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    const summary = ((json.data as Record<string, unknown>) ??
      json) as Record<string, unknown>;

    const projects = Array.isArray(summary.projects)
      ? (summary.projects as Array<Record<string, unknown>>)
      : [];
    const entry = projects.find(
      (p) => p.name === project && typeof p.total_seconds === "number",
    );
    const totalSeconds =
      typeof entry?.total_seconds === "number"
        ? entry.total_seconds
        : typeof summary.unique_total_seconds === "number"
          ? summary.unique_total_seconds
          : 0;

    const langs = Array.isArray(summary.languages)
      ? (summary.languages as Array<Record<string, unknown>>)
          .filter(
            (l) =>
              typeof l.name === "string" &&
              typeof l.total_seconds === "number",
          )
          .sort(
            (a, b) =>
              (b.total_seconds as number) - (a.total_seconds as number),
          )
      : [];
    const topLanguage = (langs[0]?.name as string) ?? "";

    const result: ProjectStat = { totalSeconds, topLanguage };
    try {
      await redis.set(cacheKey, JSON.stringify(result), "EX", 300);
    } catch {
      // ignore redis errors
    }
    return result;
  } catch {
    return null;
  }
}

// sha256, not a 32-bit rolling hash: a collision in a cache key serves one
// maker's project stats to another.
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
