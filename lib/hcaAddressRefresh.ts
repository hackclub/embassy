import { prisma } from "@/lib/prisma";
import {
  decryptPII,
  encryptPII,
} from "@/lib/encryption";
import { createLogger } from "@/lib/logger";
import {
  hasHcaAddress,
  mapHcaContactClaims,
  type HcaContactFields,
} from "@/lib/hcaProfile";
import { saveHcaUserData } from "@/lib/services/shopAddress.service";
import { addressHeldMessage } from "@/lib/shopAddressHeld";

const refreshLogger = createLogger({ component: "hca-address-refresh" });

const tokenUrl = "https://auth.hackclub.com/oauth/token";
const userinfoUrl = "https://auth.hackclub.com/oauth/userinfo";
const expirySkewSeconds = 60;
const requestTimeoutMs = 8000;
const addressScope = "address";

export interface RefreshedAddress {
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postal: string | null;
  country: string | null;
}

export type HcaAddressRefreshResult =
  | { status: "ok"; address: RefreshedAddress | null }
  | { status: "held"; message: string }
  | { status: "needs_reauth" }
  | { status: "upstream_error" };

interface PlainTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
  scope: string | null;
}

function hasAddressScope(scope: string | null | undefined): boolean {
  return (scope ?? "").split(/\s+/).includes(addressScope);
}

function isExpired(expiresAt: number | null): boolean {
  return (
    expiresAt !== null &&
    expiresAt - expirySkewSeconds <= Math.floor(Date.now() / 1000)
  );
}

export async function storeHcaSignInTokens(
  userId: string,
  account: {
    providerAccountId: string;
    access_token?: string | null;
    refresh_token?: string | null;
    expires_at?: number | null;
    token_type?: string | null;
    scope?: string | null;
  },
): Promise<void> {
  if (!account.access_token) return;
  const where = {
    userId,
    provider: "hackclub",
    providerAccountId: account.providerAccountId,
  };
  const existing = await prisma.account.findFirst({
    where,
    select: { scope: true, refresh_token: true },
  });
  // a plain login must not replace a token that was granted the address scope
  if (
    existing?.refresh_token &&
    hasAddressScope(existing.scope) &&
    !hasAddressScope(account.scope)
  ) {
    return;
  }
  await prisma.account.updateMany({
    where,
    data: {
      access_token: await encryptPII(account.access_token),
      refresh_token: account.refresh_token
        ? await encryptPII(account.refresh_token)
        : null,
      expires_at: account.expires_at ?? null,
      token_type: account.token_type ?? null,
      scope: account.scope ?? null,
      id_token: null,
    },
  });
}

async function saveTokens(
  accountId: string,
  tokens: PlainTokens,
): Promise<void> {
  await prisma.account.update({
    where: { id: accountId },
    data: {
      access_token: await encryptPII(tokens.accessToken),
      refresh_token: tokens.refreshToken
        ? await encryptPII(tokens.refreshToken)
        : null,
      expires_at: tokens.expiresAt,
      scope: tokens.scope,
    },
  });
}

async function dropTokens(accountId: string): Promise<void> {
  await prisma.account.update({
    where: { id: accountId },
    data: { access_token: null, refresh_token: null, expires_at: null },
  });
}

type RefreshOutcome =
  | { kind: "tokens"; tokens: PlainTokens }
  | { kind: "needs_reauth" }
  | { kind: "upstream_error" };

async function requestRefresh(current: PlainTokens): Promise<RefreshOutcome> {
  const clientId = process.env.AUTH_HCA_CLIENT_ID;
  const clientSecret = process.env.AUTH_HCA_CLIENT_SECRET;
  if (!current.refreshToken || !clientId || !clientSecret)
    return { kind: "needs_reauth" };
  let response: Response;
  try {
    response = await fetch(tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        Authorization: `Basic ${Buffer.from(
          `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`,
        ).toString("base64")}`,
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: current.refreshToken,
      }),
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
  } catch {
    return { kind: "upstream_error" };
  }
  // a rejected refresh token will never work again, so the maker has to sign in once more
  if (response.status === 400 || response.status === 401)
    return { kind: "needs_reauth" };
  if (!response.ok) return { kind: "upstream_error" };
  const body = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const accessToken =
    typeof body?.access_token === "string" ? body.access_token : null;
  if (!accessToken) return { kind: "upstream_error" };
  const expiresIn = Number(body?.expires_in);
  return {
    kind: "tokens",
    tokens: {
      accessToken,
      refreshToken:
        typeof body?.refresh_token === "string" && body.refresh_token
          ? body.refresh_token
          : current.refreshToken,
      expiresAt:
        Number.isFinite(expiresIn) && expiresIn > 0
          ? Math.floor(Date.now() / 1000) + expiresIn
          : null,
      scope:
        typeof body?.scope === "string" && body.scope
          ? body.scope
          : current.scope,
    },
  };
}

type UserinfoOutcome =
  | { kind: "claims"; claims: unknown }
  | { kind: "unauthorized" }
  | { kind: "upstream_error" };

async function requestUserinfo(accessToken: string): Promise<UserinfoOutcome> {
  let response: Response;
  try {
    response = await fetch(userinfoUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
  } catch {
    return { kind: "upstream_error" };
  }
  if (response.status === 401 || response.status === 403)
    return { kind: "unauthorized" };
  if (!response.ok) return { kind: "upstream_error" };
  const claims = await response.json().catch(() => null);
  if (!claims || typeof claims !== "object") return { kind: "upstream_error" };
  return { kind: "claims", claims };
}

const addressColumns = [
  ["addressLine1", "line1"],
  ["addressLine2", "line2"],
  ["addressCity", "city"],
  ["addressState", "state"],
  ["addressPostal", "postal"],
  ["addressCountry", "country"],
] as const;

// a successful answer with no address clears the stored one; any failure leaves it alone
async function writeContact(userId: string, fields: HcaContactFields) {
  const data: Record<string, string | null> = {};
  for (const [column] of addressColumns) data[column] = fields[column] ?? null;
  if (fields.phoneNumber) data.phoneNumber = fields.phoneNumber;
  return saveHcaUserData(userId, data);
}

function toRefreshedAddress(fields: HcaContactFields): RefreshedAddress | null {
  if (!hasHcaAddress(fields)) return null;
  return {
    line1: fields.addressLine1 ?? null,
    line2: fields.addressLine2 ?? null,
    city: fields.addressCity ?? null,
    state: fields.addressState ?? null,
    postal: fields.addressPostal ?? null,
    country: fields.addressCountry ?? null,
  };
}

export async function refreshHcaAddress(
  userId: string,
): Promise<HcaAddressRefreshResult> {
  const account = await prisma.account.findFirst({
    where: { userId, provider: "hackclub" },
    select: {
      id: true,
      access_token: true,
      refresh_token: true,
      expires_at: true,
      scope: true,
    },
  });
  if (!account?.access_token || !hasAddressScope(account.scope)) {
    return { status: "needs_reauth" };
  }

  let tokens: PlainTokens;
  try {
    tokens = {
      accessToken: await decryptPII(account.access_token),
      refreshToken: account.refresh_token
        ? await decryptPII(account.refresh_token)
        : null,
      expiresAt: account.expires_at,
      scope: account.scope,
    };
  } catch {
    refreshLogger.warn({ userId }, "hca_token_decrypt_failed");
    return { status: "needs_reauth" };
  }

  let refreshedAlready = false;
  const refresh = async (): Promise<HcaAddressRefreshResult | null> => {
    refreshedAlready = true;
    const outcome = await requestRefresh(tokens);
    if (outcome.kind === "upstream_error") return { status: "upstream_error" };
    if (
      outcome.kind === "needs_reauth" ||
      !hasAddressScope(outcome.tokens.scope)
    ) {
      if (outcome.kind === "needs_reauth") await dropTokens(account.id);
      return { status: "needs_reauth" };
    }
    tokens = outcome.tokens;
    await saveTokens(account.id, tokens);
    return null;
  };

  if (isExpired(tokens.expiresAt)) {
    const failure = await refresh();
    if (failure) return failure;
  }

  let userinfo = await requestUserinfo(tokens.accessToken);
  if (userinfo.kind === "unauthorized" && !refreshedAlready) {
    const failure = await refresh();
    if (failure) return failure;
    userinfo = await requestUserinfo(tokens.accessToken);
  }
  if (userinfo.kind === "unauthorized") return { status: "needs_reauth" };
  if (userinfo.kind === "upstream_error") return { status: "upstream_error" };

  const fields = mapHcaContactClaims(userinfo.claims);
  const { held } = await writeContact(userId, fields);
  if (held) return { status: "held", message: addressHeldMessage };
  return { status: "ok", address: toRefreshedAddress(fields) };
}
