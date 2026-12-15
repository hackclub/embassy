import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { encryptPII, decryptPII } from "@/lib/encryption";
import { fetchWithTimeout, AUTH_TIMEOUT_MS } from "@/lib/http";
import { getBaseUrl } from "@/lib/base-url";
import { logLinkEvent } from "@/lib/hackatime";

const defaultApiUrl = "https://api.lapse.hackclub.com";
const lapseScopes = "timelapse:read user:read";
const stateCookieBase = "lapse_oauth_state";
const verifierCookieBase = "lapse_oauth_verifier";
const stateHexPattern = /^[0-9a-f]{64}$/;
const verifierPattern = /^[A-Za-z0-9_-]{43,128}$/;
const userIdPattern = /^[A-Za-z0-9_-]{1,64}$/;
const pageSize = 100;
const maxPages = 20;
// refresh a little early so a token never expires mid-request
const expirySkewMs = 60_000;

export const lapseMaxClipsPerEntry = 10;

export type LapseTimelapse = {
  id: string;
  name: string;
  durationSeconds: number;
  thumbnailUrl?: string;
};

export type LapseLinkStatus =
  | "linked"
  | "denied"
  | "state_mismatch"
  | "token_error"
  | "already_linked"
  | "unconfigured";

export type LapseTimelapseRead =
  | { kind: "ok"; timelapses: LapseTimelapse[] }
  | { kind: "notLinked" }
  | { kind: "expired" }
  | { kind: "unavailable" };

export type LinkedLapse = { lapseUserId: string | null; linkedAt: Date };

type LapseTokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  scope: string | null;
};

function isBlank(value: string | undefined): boolean {
  const trimmed = (value ?? "").trim().toLowerCase();
  return !trimmed || trimmed === "placeholder";
}

export function isLapseConfigured(): boolean {
  return (
    !isBlank(process.env.AUTH_LAPSE_CLIENT_ID) &&
    !isBlank(process.env.AUTH_LAPSE_CLIENT_SECRET)
  );
}

export function lapseApiUrl(): string {
  const configured = (process.env.LAPSE_API_URL ?? "").trim();
  return (configured || defaultApiUrl).replace(/\/+$/, "");
}

export function lapseRedirectUri(origin?: string): string {
  return `${getBaseUrl(origin)}/api/lapse/callback`;
}

function secureCookies(): boolean {
  return getBaseUrl().startsWith("https://");
}

export function lapseStateCookieName(): string {
  return secureCookies() ? `__Host-${stateCookieBase}` : stateCookieBase;
}

export function lapseVerifierCookieName(): string {
  return secureCookies() ? `__Host-${verifierCookieBase}` : verifierCookieBase;
}

export function newLapseState(): string {
  return randomBytes(32).toString("hex");
}

export function newCodeVerifier(): string {
  return randomBytes(48).toString("base64url");
}

export function codeChallengeFor(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function bindLapseState(userId: string, state: string): string {
  return `${userId}.${state}`;
}

export function readLapseBoundState(
  raw: string | undefined | null,
): { userId: string; state: string } | null {
  if (!raw) return null;
  const separator = raw.indexOf(".");
  if (separator <= 0 || separator !== raw.lastIndexOf(".")) return null;
  const userId = raw.slice(0, separator);
  const state = raw.slice(separator + 1);
  if (!userIdPattern.test(userId) || !stateHexPattern.test(state)) return null;
  return { userId, state };
}

export function buildLapseAuthorizeUrl(
  state: string,
  codeChallenge: string,
  origin?: string,
): string {
  const url = new URL(`${lapseApiUrl()}/api/auth/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", process.env.AUTH_LAPSE_CLIENT_ID ?? "");
  url.searchParams.set("redirect_uri", lapseRedirectUri(origin));
  url.searchParams.set("scope", lapseScopes);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

function parseTokenSet(data: unknown, now: Date): LapseTokenSet | null {
  if (!data || typeof data !== "object") return null;
  const body = data as Record<string, unknown>;
  if (typeof body.access_token !== "string" || !body.access_token) return null;
  const expiresIn = Number(body.expires_in);
  return {
    accessToken: body.access_token,
    refreshToken:
      typeof body.refresh_token === "string" && body.refresh_token
        ? body.refresh_token
        : null,
    expiresAt:
      Number.isFinite(expiresIn) && expiresIn > 0
        ? new Date(now.getTime() + expiresIn * 1000)
        : null,
    scope: typeof body.scope === "string" ? body.scope : null,
  };
}

async function requestTokens(
  params: Record<string, string>,
): Promise<
  | { kind: "ok"; tokens: LapseTokenSet }
  | { kind: "rejected" }
  | { kind: "unavailable" }
> {
  try {
    const res = await fetchWithTimeout(`${lapseApiUrl()}/api/auth/token`, {
      timeoutMs: AUTH_TIMEOUT_MS,
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        client_id: process.env.AUTH_LAPSE_CLIENT_ID ?? "",
        client_secret: process.env.AUTH_LAPSE_CLIENT_SECRET ?? "",
        ...params,
      }),
      cache: "no-store",
    });
    if (res.status === 400 || res.status === 401) return { kind: "rejected" };
    if (!res.ok) return { kind: "unavailable" };
    const tokens = parseTokenSet(await res.json(), new Date());
    return tokens ? { kind: "ok", tokens } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

async function fetchLapseUserId(accessToken: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(`${lapseApiUrl()}/api/user/myself`, {
      timeoutMs: AUTH_TIMEOUT_MS,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      ok?: unknown;
      data?: { user?: { id?: unknown } | null };
    };
    const id = body.ok === true ? body.data?.user?.id : undefined;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

export type LapseCallbackInput = {
  userId: string;
  code: string | null;
  providerError: boolean;
  state: string | null;
  boundCookie: string | null | undefined;
  verifier: string | null | undefined;
};

export async function completeLapseLink(
  input: LapseCallbackInput,
): Promise<LapseLinkStatus> {
  if (!isLapseConfigured()) return "unconfigured";
  const bound = readLapseBoundState(input.boundCookie);
  if (
    !input.state ||
    !bound ||
    bound.state !== input.state ||
    bound.userId !== input.userId
  ) {
    return "state_mismatch";
  }
  if (!input.verifier || !verifierPattern.test(input.verifier))
    return "state_mismatch";
  if (input.providerError || !input.code) return "denied";

  const exchanged = await requestTokens({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: lapseRedirectUri(),
    code_verifier: input.verifier,
  });
  if (exchanged.kind !== "ok") return "token_error";

  const lapseUserId = await fetchLapseUserId(exchanged.tokens.accessToken);
  if (!lapseUserId) return "token_error";

  const taken = await prisma.lapseAccount.findFirst({
    where: { lapseUserId, NOT: { userId: input.userId } },
    select: { id: true },
  });
  if (taken) return "already_linked";

  const stored = await tokenColumns(exchanged.tokens);
  await prisma.lapseAccount.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, lapseUserId, ...stored },
    update: { lapseUserId, linkedAt: new Date(), ...stored },
  });
  await logLinkEvent({
    action: "IDENTITY_LINKED",
    userId: input.userId,
    provider: "lapse",
    accountId: lapseUserId,
  });
  return "linked";
}

async function tokenColumns(tokens: LapseTokenSet) {
  return {
    accessTokenEncrypted: await encryptPII(tokens.accessToken),
    refreshTokenEncrypted: tokens.refreshToken
      ? await encryptPII(tokens.refreshToken)
      : null,
    accessTokenExpiresAt: tokens.expiresAt,
    scope: tokens.scope,
  };
}

export async function getLinkedLapse(
  userId: string,
): Promise<LinkedLapse | null> {
  const account = await prisma.lapseAccount.findUnique({
    where: { userId },
    select: { lapseUserId: true, linkedAt: true },
  });
  return account ?? null;
}

export async function disconnectLapse(userId: string): Promise<void> {
  const removed = await prisma.lapseAccount.deleteMany({ where: { userId } });
  if (removed.count > 0) {
    await logLinkEvent({
      action: "IDENTITY_UNLINKED",
      userId,
      provider: "lapse",
      accountId: null,
    });
  }
}

type UsableToken =
  | { kind: "ok"; accessToken: string }
  | { kind: "notLinked" }
  | { kind: "expired" }
  | { kind: "unavailable" };

const refreshesInFlight = new Map<string, Promise<UsableToken>>();

function tokenIsFresh(expiresAt: Date | null): boolean {
  return !expiresAt || expiresAt.getTime() - expirySkewMs > Date.now();
}

async function usableAccessToken(userId: string): Promise<UsableToken> {
  const account = await prisma.lapseAccount.findUnique({ where: { userId } });
  if (!account) return { kind: "notLinked" };
  if (tokenIsFresh(account.accessTokenExpiresAt))
    return {
      kind: "ok",
      accessToken: await decryptPII(account.accessTokenEncrypted),
    };
  const running = refreshesInFlight.get(userId);
  if (running) return running;
  const refresh = refreshAccessToken(userId).finally(() =>
    refreshesInFlight.delete(userId),
  );
  refreshesInFlight.set(userId, refresh);
  return refresh;
}

async function refreshAccessToken(userId: string): Promise<UsableToken> {
  // re-read so a refresh finished by another request is used instead of repeated
  const account = await prisma.lapseAccount.findUnique({ where: { userId } });
  if (!account) return { kind: "notLinked" };
  if (tokenIsFresh(account.accessTokenExpiresAt))
    return {
      kind: "ok",
      accessToken: await decryptPII(account.accessTokenEncrypted),
    };
  const staleRefreshToken = account.refreshTokenEncrypted;
  if (!staleRefreshToken) {
    await prisma.lapseAccount.deleteMany({ where: { userId } });
    return { kind: "expired" };
  }
  const refreshed = await requestTokens({
    grant_type: "refresh_token",
    refresh_token: await decryptPII(staleRefreshToken),
  });
  if (refreshed.kind === "unavailable") return { kind: "unavailable" };
  if (refreshed.kind === "rejected") {
    // another instance may have rotated the token meanwhile, only unlink if unchanged
    await prisma.lapseAccount.deleteMany({
      where: { userId, refreshTokenEncrypted: staleRefreshToken },
    });
    return { kind: "expired" };
  }
  const columns = await tokenColumns(refreshed.tokens);
  await prisma.lapseAccount.update({
    where: { userId },
    data: {
      ...columns,
      refreshTokenEncrypted: columns.refreshTokenEncrypted ?? staleRefreshToken,
    },
  });
  return { kind: "ok", accessToken: refreshed.tokens.accessToken };
}

type TimelapseRow = {
  id?: unknown;
  name?: unknown;
  duration?: unknown;
  visibility?: unknown;
  thumbnailUrl?: unknown;
};

export function timelapseFromRow(row: TimelapseRow): LapseTimelapse | null {
  if (typeof row.id !== "string" || !row.id) return null;
  if (row.visibility === "FAILED_PROCESSING") return null;
  const duration = Number(row.duration);
  if (!Number.isFinite(duration) || duration < 0) return null;
  const name = typeof row.name === "string" ? row.name : "";
  const thumbnailUrl =
    typeof row.thumbnailUrl === "string" &&
    row.thumbnailUrl.startsWith("https://")
      ? row.thumbnailUrl
      : undefined;
  return {
    id: row.id,
    name,
    durationSeconds: Math.round(duration),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
}

export async function listOwnTimelapses(
  userId: string,
): Promise<LapseTimelapseRead> {
  const token = await usableAccessToken(userId);
  if (token.kind !== "ok") return token;

  const timelapses: LapseTimelapse[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(`${lapseApiUrl()}/api/timelapse/myPublishedTimelapses`);
    url.searchParams.set("limit", String(pageSize));
    if (cursor) url.searchParams.set("cursor", cursor);
    let body: {
      ok?: unknown;
      data?: { timelapses?: unknown; nextCursor?: unknown };
    };
    try {
      const res = await fetchWithTimeout(url, {
        headers: {
          Authorization: `Bearer ${token.accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) return { kind: "expired" };
      if (!res.ok) return { kind: "unavailable" };
      body = await res.json();
    } catch {
      return { kind: "unavailable" };
    }
    if (body.ok !== true || !Array.isArray(body.data?.timelapses))
      return { kind: "unavailable" };
    for (const row of body.data.timelapses as TimelapseRow[]) {
      const timelapse = timelapseFromRow(row);
      if (timelapse) timelapses.push(timelapse);
    }
    cursor =
      typeof body.data.nextCursor === "string" && body.data.nextCursor
        ? body.data.nextCursor
        : null;
    if (!cursor) return { kind: "ok", timelapses };
  }
  return { kind: "ok", timelapses };
}
