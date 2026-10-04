// Server-only: holds OAuth secrets and PII tokens.
import { prisma } from "@/lib/prisma";
import { encryptPII, decryptPII } from "@/lib/encryption";
import { getBaseUrl, logLinkEvent } from "@/lib/hackatime";

// The OAuth state <-> user binding is provider-agnostic and lives with the
// Hackatime helpers; re-exported here so the Lapse routes keep one import.
export {
  getBaseUrl,
  newOAuthState,
  bindStateToUser,
  readBoundState,
} from "@/lib/hackatime";
import { fetchWithTimeout, AUTH_TIMEOUT_MS } from "@/lib/http";

export const LAPSE_API_BASE = "https://api.lapse.hackclub.com";
export const LAPSE_STATE_COOKIE = "lapse_oauth_state";
export const LAPSE_VERIFIER_COOKIE = "lapse_oauth_verifier";
export const LAPSE_OAUTH_SCOPES = ["timelapse:read", "user:read"] as const;

export function isLapseConfigured(): boolean {
  const id = process.env.AUTH_LAPSE_CLIENT_ID ?? "";
  const secret = process.env.AUTH_LAPSE_CLIENT_SECRET ?? "";
  const placeholder = (v: string) => !v || v.trim().toLowerCase() === "placeholder";
  return !placeholder(id) && !placeholder(secret);
}

function cookieName(base: string): string {
  return getBaseUrl().startsWith("https://") ? `__Host-${base}` : base;
}

export function stateCookieName(): string {
  return cookieName(LAPSE_STATE_COOKIE);
}

export function verifierCookieName(): string {
  return cookieName(LAPSE_VERIFIER_COOKIE);
}

export function getRedirectUri(origin?: string): string {
  return `${getBaseUrl(origin)}/api/lapse/callback`;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return Buffer.from(binary, "binary").toString("base64url");
}

export function newCodeVerifier(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

export async function buildAuthorizeUrl(state: string, verifier: string, origin?: string): Promise<string> {
  const url = new URL(`${LAPSE_API_BASE}/api/auth/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", process.env.AUTH_LAPSE_CLIENT_ID ?? "");
  url.searchParams.set("redirect_uri", getRedirectUri(origin));
  url.searchParams.set("scope", LAPSE_OAUTH_SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", await codeChallenge(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export type LapseTokenSet = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

export async function exchangeCodeForToken(
  code: string,
  verifier: string,
  origin?: string,
): Promise<LapseTokenSet | null> {
  try {
    const res = await fetchWithTimeout(`${LAPSE_API_BASE}/api/auth/token`, {
      timeoutMs: AUTH_TIMEOUT_MS,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: getRedirectUri(origin),
        client_id: process.env.AUTH_LAPSE_CLIENT_ID ?? "",
        client_secret: process.env.AUTH_LAPSE_CLIENT_SECRET ?? "",
        code_verifier: verifier,
      }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (typeof data.access_token !== "string" || !data.access_token) return null;
    return {
      access_token: data.access_token,
      ...(typeof data.refresh_token === "string" ? { refresh_token: data.refresh_token } : {}),
      ...(typeof data.expires_in === "number" ? { expires_in: data.expires_in } : {}),
      ...(typeof data.scope === "string" ? { scope: data.scope } : {}),
    };
  } catch {
    return null;
  }
}


export type LapseMe = {
  id: string;
  handle: string;
  displayName: string;
  /**
   * Hack Club Slack user id registered on the Lapse account.
   *
   * `/api/user/myself` returns no email (checked against Lapse's published
   * OpenAPI schema: id, createdAt, handle, displayName, profilePictureUrl,
   * bio, urls, hackatimeId, slackId, private), so this is the only
   * provider-asserted claim that can bind the authorised Lapse identity to the
   * maker who started the flow: same Slack id in the same Hack Club identity
   * system, same person.
   */
  slackId: string | null;
};

type LapseResult<T> = { ok: true; data: T } | { ok: false; error: string; message: string };

async function lapseGet<T>(token: string, path: string, params?: Record<string, string>): Promise<LapseResult<T> | null> {
  try {
    const url = new URL(`${LAPSE_API_BASE}/api${path}`);
    for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);
    const res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as LapseResult<T>;
  } catch {
    return null;
  }
}

export async function fetchMe(token: string): Promise<LapseMe | null> {
  const res = await lapseGet<{
    user: {
      id: string;
      handle: string;
      displayName: string;
      slackId?: string | null;
    } | null;
  }>(
    token,
    "/user/myself",
  );
  const user = res?.ok ? res.data.user : null;
  if (!user) return null;
  return {
    id: user.id,
    handle: user.handle,
    displayName: user.displayName,
    slackId:
      typeof user.slackId === "string" && user.slackId ? user.slackId : null,
  };
}

export type LapseTimelapse = {
  id: string;
  title: string;
  createdAt: number;
  duration: number;
  visibility: string;
  playbackUrl: string | null;
  thumbnailUrl: string | null;
  hackatimeProject: string | null;
};

export async function fetchMyTimelapses(
  token: string,
  opts?: { cursor?: string; limit?: number },
): Promise<{ timelapses: LapseTimelapse[]; nextCursor: string | null } | null> {
  const limit = Math.min(Math.max(opts?.limit ?? 20, 1), 100);
  const res = await lapseGet<{
    timelapses: Array<{
      id: string;
      name: string;
      createdAt: number;
      duration: number;
      visibility: string;
      playbackUrl: string | null;
      thumbnailUrl: string | null;
      private?: { hackatimeProject?: string | null };
    }>;
    nextCursor: string | null;
  }>(token, "/timelapse/myPublishedTimelapses", {
    limit: String(limit),
    ...(opts?.cursor ? { cursor: opts.cursor } : {}),
  });
  if (!res?.ok) return null;
  return {
    timelapses: res.data.timelapses.map((t) => ({
      id: t.id,
      title: t.name,
      createdAt: t.createdAt,
      duration: t.duration,
      visibility: t.visibility,
      playbackUrl: t.playbackUrl,
      thumbnailUrl: t.thumbnailUrl,
      hackatimeProject: t.private?.hackatimeProject ?? null,
    })),
    nextCursor: res.data.nextCursor,
  };
}


export class LapseAlreadyLinkedException extends Error {
  constructor() {
    super("This Lapse account is already linked to another user");
    this.name = "LapseAlreadyLinkedException";
  }
}

async function tokenEnvelope(accessToken: string, refreshToken?: string): Promise<string> {
  return encryptPII(JSON.stringify({ access_token: accessToken, ...(refreshToken ? { refresh_token: refreshToken } : {}) }));
}

function readEnvelope(stored: string): { access_token?: string; refresh_token?: string } | null {
  try {
    const parsed = JSON.parse(stored) as { access_token?: unknown; refresh_token?: unknown };
    if (typeof parsed.access_token !== "string") return null;
    return {
      access_token: parsed.access_token,
      ...(typeof parsed.refresh_token === "string" ? { refresh_token: parsed.refresh_token } : {}),
    };
  } catch {
    return null;
  }
}

export async function linkUser(userId: string, lapseUid: string, token: LapseTokenSet): Promise<void> {
  const accessToken = await tokenEnvelope(token.access_token, token.refresh_token);
  await prisma.$transaction(async (tx) => {
    const existing = await tx.account.findUnique({
      where: { provider_providerAccountId: { provider: "lapse", providerAccountId: lapseUid } },
    });
    const existingUser = await tx.user.findFirst({ where: { lapseUid }, select: { id: true } });
    if ((existing && existing.userId !== userId) || (existingUser && existingUser.id !== userId)) {
      throw new LapseAlreadyLinkedException();
    }
    await tx.account.upsert({
      where: { provider_providerAccountId: { provider: "lapse", providerAccountId: lapseUid } },
      update: {
        userId,
        type: "oauth",
        access_token: accessToken,
        token_type: "Bearer",
        scope: LAPSE_OAUTH_SCOPES.join(" "),
      },
      create: {
        userId,
        type: "oauth",
        provider: "lapse",
        providerAccountId: lapseUid,
        access_token: accessToken,
        token_type: "Bearer",
        scope: LAPSE_OAUTH_SCOPES.join(" "),
      },
    });
    await tx.user.update({
      where: { id: userId },
      data: { lapseUid, lapseLinkedAt: new Date(), lapseTokenEncrypted: accessToken },
    });
  });
  await logLinkEvent({
    action: "IDENTITY_LINKED",
    userId,
    provider: "lapse",
    accountId: lapseUid,
  });
}

export async function unlinkUser(userId: string): Promise<void> {
  await prisma.$transaction([
    prisma.account.deleteMany({ where: { userId, provider: "lapse" } }),
    prisma.user.update({
      where: { id: userId },
      data: { lapseUid: null, lapseLinkedAt: null, lapseTokenEncrypted: null },
    }),
  ]);
  await logLinkEvent({
    action: "IDENTITY_UNLINKED",
    userId,
    provider: "lapse",
    accountId: null,
  });
}

async function refreshAccessToken(refreshToken: string): Promise<LapseTokenSet | null> {
  try {
    const res = await fetchWithTimeout(`${LAPSE_API_BASE}/api/auth/token`, {
      timeoutMs: AUTH_TIMEOUT_MS,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: process.env.AUTH_LAPSE_CLIENT_ID ?? "",
        client_secret: process.env.AUTH_LAPSE_CLIENT_SECRET ?? "",
      }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (typeof data.access_token !== "string" || !data.access_token) return null;
    return {
      access_token: data.access_token,
      refresh_token: typeof data.refresh_token === "string" ? data.refresh_token : refreshToken,
      ...(typeof data.expires_in === "number" ? { expires_in: data.expires_in } : {}),
      ...(typeof data.scope === "string" ? { scope: data.scope } : {}),
    };
  } catch {
    return null;
  }
}

export async function getLinkedAccount(
  userId: string,
): Promise<{ lapseUid: string; accessToken: string } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { lapseUid: true, lapseTokenEncrypted: true },
  });
  if (!user?.lapseUid) return null;
  const account = await prisma.account.findUnique({
    where: { provider_providerAccountId: { provider: "lapse", providerAccountId: user.lapseUid } },
  });
  const stored = user.lapseTokenEncrypted || account?.access_token || null;
  if (!stored) return null;
  let envelope: { access_token?: string; refresh_token?: string } | null = null;
  try {
    const plain = await decryptPII(stored);
    envelope = readEnvelope(plain || stored);
  } catch {
    return null;
  }
  if (!envelope?.access_token) return null;
  if (envelope.refresh_token) {
    const refreshed = await refreshAccessToken(envelope.refresh_token);
    if (refreshed) {
      const next = await tokenEnvelope(refreshed.access_token, refreshed.refresh_token);
      try {
        await prisma.$transaction([
          prisma.account.updateMany({ where: { userId, provider: "lapse" }, data: { access_token: next } }),
          prisma.user.update({ where: { id: userId }, data: { lapseTokenEncrypted: next } }),
        ]);
      } catch {
        // Persisting the refreshed token is best-effort; the in-memory token is still valid.
      }
      return { lapseUid: user.lapseUid, accessToken: refreshed.access_token };
    }
  }
  return { lapseUid: user.lapseUid, accessToken: envelope.access_token };
}
