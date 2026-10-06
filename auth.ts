import NextAuth from "next-auth";
import type { NextRequest } from "next/server";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { AdapterUser, AdapterAccount } from "@auth/core/adapters";
import type { OIDCConfig } from "@auth/core/providers/oauth";
import { prisma } from "@/lib/prisma";
import { splitStreetAddress } from "@/lib/split-street-address";
import { JWT_MAX_AGE_DAYS } from "@/lib/constants";
import { redis } from "@/lib/redis";
import { auditLog } from "@/lib/audit";
import { getClientInfo } from "@/lib/request-id";
import { createLogger } from "@/lib/logger";
import { encryptIfPlaintext } from "@/lib/encryption";

const prismaAdapter = PrismaAdapter(prisma);
const authLogger = createLogger({ component: "auth" });

const providers: [OIDCConfig<Record<string, unknown>>] = [
  {
    id: "hackclub",
    name: "Hack Club",
    type: "oidc",
    issuer: "https://auth.hackclub.com",
    allowDangerousEmailAccountLinking: true,
    clientId: process.env.AUTH_HCA_CLIENT_ID,
    clientSecret: process.env.AUTH_HCA_CLIENT_SECRET,
    authorization: {
      params: { scope: "openid profile email name slack_id verification_status phone birthdate address" },
    },
    token: "https://auth.hackclub.com/oauth/token",
    profile(profile) {
      const p = profile as Record<string, unknown>;
      const identity =
        p.identity && typeof p.identity === "object"
          ? (p.identity as Record<string, unknown>)
          : null;
      const str = (v: unknown): string | null =>
        typeof v === "string" && v ? v : null;
      const sub = str(p.sub) ?? str(identity?.id);
      if (!sub) {
        throw new Error("OIDC profile missing subject claim (sub)");
      }
      const emailVerified =
        p.email_verified === true || identity?.email_verified === true;
      const email =
        (emailVerified ? (str(p.email) ?? str(identity?.primary_email)) : null) ??
        null;
      const address =
        p.address && typeof p.address === "object"
          ? (p.address as Record<string, unknown>)
          : null;
      const addresses = identity?.addresses;
      const primaryAddress =
        Array.isArray(addresses)
          ? ((addresses.find(
              (a) => typeof a === "object" && a !== null && (a as Record<string, unknown>).primary === true,
            ) ?? addresses[0]) as Record<string, unknown> | undefined)
          : undefined;
      const birthdate =
        str(p.birthdate) ?? str(identity?.birthday) ?? null;
      return {
        id: sub,
        name: str(p.name) ?? str(identity?.display_name) ?? null,
        displayName: str(identity?.display_name) ?? null,
        firstName:
          str(p.given_name) ?? str(identity?.first_name) ?? null,
        lastName:
          str(p.family_name) ?? str(identity?.last_name) ?? null,
        email,
        emailVerified: emailVerified ? new Date() : null,
        image: (p.avatar as string) ?? (p.picture as string) ?? null,
        slackId: str(p.slack_id) ?? str(identity?.slack_id) ?? null,
        hcaId: sub,
        birthdate,
        addressLine1:
          str(address?.street_address) ?? str(primaryAddress?.line_1) ?? null,
        addressLine2:
          str(address?.extended_address) ?? str(primaryAddress?.line_2) ?? null,
        addressCity:
          str(address?.locality) ?? str(primaryAddress?.city) ?? null,
        addressState:
          str(address?.region) ?? str(primaryAddress?.state) ?? null,
        addressPostal:
          str(address?.postal_code) ?? str(primaryAddress?.postal_code) ?? null,
        addressCountry:
          str(address?.country) ?? str(primaryAddress?.country) ?? null,
        verificationStatus:
          str(p.verification_status) ?? str(identity?.verification_status) ?? null,
        yswsEligible:
          typeof p.ysws_eligible === "boolean"
            ? p.ysws_eligible
            : typeof identity?.ysws_eligible === "boolean"
              ? identity.ysws_eligible
              : null,
      };
    },
  } satisfies OIDCConfig<Record<string, unknown>>,
];

if (providers.length !== 1 || providers[0]?.id !== "hackclub") {
  throw new Error(
    "allowDangerousEmailAccountLinking is unsafe: hackclub must be the only auth provider.",
  );
}

const REVOKED_PREFIX = "auth:revoked:";
const REVOCATION_TTL_SECONDS = JWT_MAX_AGE_DAYS * 24 * 60 * 60;

const JTI_RE = /^[0-9a-f]{32}$/;

function newSessionId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function revokeSession(jti: string | undefined): Promise<boolean> {
  if (!jti || !JTI_RE.test(jti)) return false;
  try {
    await redis.set(`${REVOKED_PREFIX}${jti}`, "1", "EX", REVOCATION_TTL_SECONDS);
    return true;
  } catch (e) {
    authLogger.error(
      { err: e instanceof Error ? e.message : String(e) },
      "session_revocation_failed",
    );
    return false;
  }
}

const EPOCH_KEY = "auth:epoch";

// Every JWT carries an `iat`. Bumping the epoch to now invalidates every token that
// was issued before it, in one write, which is the only way to sign everybody out at
// once: the session id (jti) lives only in each browser's cookie, so there is no
// server side list of who is signed in to walk.
export async function currentSessionEpochSeconds(): Promise<number> {
  try {
    const raw = await redis.get(EPOCH_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch (e) {
    authLogger.error(
      { err: e instanceof Error ? e.message : String(e) },
      "session_epoch_read_failed",
    );
    return 0;
  }
}

export async function isSessionRevoked(jti: string | undefined): Promise<boolean> {
  if (!jti || !JTI_RE.test(jti)) return false;
  try {
    return (await redis.exists(`${REVOKED_PREFIX}${jti}`)) === 1;
  } catch (e) {
    authLogger.error(
      { err: e instanceof Error ? e.message : String(e) },
      "session_revocation_check_failed",
    );
    return false;
  }
}

async function isSessionSuperseded(iat: number | undefined): Promise<boolean> {
  if (typeof iat !== "number" || !Number.isFinite(iat)) return false;
  return iat < (await currentSessionEpochSeconds());
}

const authResult = NextAuth({
  adapter: {
    ...prismaAdapter,
    async createUser(user) {
      const extra = user as {
        displayName?: string | null;
        slackId?: string | null;
        hcaId?: string | null;
        firstName?: string | null;
        lastName?: string | null;
        birthdate?: string | null;
        addressLine1?: string | null;
        addressLine2?: string | null;
        addressCity?: string | null;
        addressState?: string | null;
        addressPostal?: string | null;
        addressCountry?: string | null;
        verificationStatus?: string | null;
        yswsEligible?: boolean | null;
      };
      return (await prisma.user.create({
        data: {
          name: user.name ?? null,
          displayName: extra.displayName ?? null,
          email: user.email ?? null,
          image: user.image ?? null,
          emailVerified: user.emailVerified ?? null,
          slackId: extra.slackId ?? null,
          hcaId: extra.hcaId ?? null,
          firstName: await encryptIfPlaintext(extra.firstName),
          lastName: await encryptIfPlaintext(extra.lastName),
          birthdate: extra.birthdate ? new Date(extra.birthdate) : null,
          addressLine1: await encryptIfPlaintext(extra.addressLine1),
          addressLine2: await encryptIfPlaintext(extra.addressLine2),
          addressCity: await encryptIfPlaintext(extra.addressCity),
          addressState: await encryptIfPlaintext(extra.addressState),
          addressPostal: await encryptIfPlaintext(extra.addressPostal),
          addressCountry: await encryptIfPlaintext(extra.addressCountry),
          verificationStatus: extra.verificationStatus ?? null,
          yswsEligible: extra.yswsEligible ?? null,
        },
      })) as unknown as AdapterUser;
    },
    async updateUser(user) {
      const data: Record<string, unknown> = {};
      if (user.name !== undefined) data.name = user.name;
      if (user.email !== undefined) data.email = user.email;
      if (user.image !== undefined) data.image = user.image;
      if (user.emailVerified !== undefined) data.emailVerified = user.emailVerified;
      const extra = user as {
        displayName?: string | null;
        slackId?: string | null;
        hcaId?: string | null;
        firstName?: string | null;
        lastName?: string | null;
        birthdate?: string | null;
        addressLine1?: string | null;
        addressLine2?: string | null;
        addressCity?: string | null;
        addressState?: string | null;
        addressPostal?: string | null;
        addressCountry?: string | null;
        verificationStatus?: string | null;
        yswsEligible?: boolean | null;
      };
      if (extra.slackId !== undefined) data.slackId = extra.slackId;
      if (extra.displayName !== undefined) data.displayName = extra.displayName;
      if (extra.hcaId !== undefined) data.hcaId = extra.hcaId;
      if (extra.firstName !== undefined)
        data.firstName = await encryptIfPlaintext(extra.firstName);
      if (extra.lastName !== undefined)
        data.lastName = await encryptIfPlaintext(extra.lastName);
      if (extra.birthdate !== undefined)
        data.birthdate = extra.birthdate ? new Date(extra.birthdate) : null;
      if (extra.addressLine1 !== undefined)
        data.addressLine1 = await encryptIfPlaintext(extra.addressLine1);
      if (extra.addressLine2 !== undefined)
        data.addressLine2 = await encryptIfPlaintext(extra.addressLine2);
      if (extra.addressCity !== undefined)
        data.addressCity = await encryptIfPlaintext(extra.addressCity);
      if (extra.addressState !== undefined)
        data.addressState = await encryptIfPlaintext(extra.addressState);
      if (extra.addressPostal !== undefined)
        data.addressPostal = await encryptIfPlaintext(extra.addressPostal);
      if (extra.addressCountry !== undefined)
        data.addressCountry = await encryptIfPlaintext(extra.addressCountry);
      if (extra.verificationStatus !== undefined)
        data.verificationStatus = extra.verificationStatus;
      if (extra.yswsEligible !== undefined) data.yswsEligible = extra.yswsEligible;
      return (await prisma.user.update({
        where: { id: user.id! },
        data,
      })) as unknown as AdapterUser;
    },
    async linkAccount(account) {
      const stripped = {
        ...account,
        access_token: null,
        refresh_token: null,
        id_token: null,
      } as unknown as AdapterAccount;
      await prismaAdapter.linkAccount!(stripped);
    },
  },
  session: {
    strategy: "jwt",
    maxAge: JWT_MAX_AGE_DAYS * 24 * 60 * 60,
  },
  trustHost: true,
  providers,
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.jti = newSessionId();
        const slackId = (user as { slackId?: string | null }).slackId;
        if (slackId !== undefined) token.slackId = slackId;
      }
      // discoverySource is written at runtime by saveDiscoveryAction, so a token
      // that remembers it stays wrong for the whole 30 day life of the cookie. The
      // proxy gate reads it on every request, so a stale null bounces the user to
      // /welcome, /welcome then redirects them back, and they loop until re-login.
      // One indexed primary key lookup per call is cheaper than that.
      if (token.id) {
        const row = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { discoverySource: true },
        });
        token.discoverySource = row?.discoverySource ?? null;
      }

      if (await isSessionRevoked(token.jti) || (await isSessionSuperseded(token.iat))) {
        authLogger.warn({ userId: token.id }, "rejected_revoked_session");
        return null;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string;
      }
      if (session.user) {
        session.user.slackId = (token.slackId as string | null | undefined) ?? null;
        session.user.discoverySource =
          (token.discoverySource as string | null | undefined) ?? null;
      }
      return session;
    },
  },
  events: {
    async signIn({ user, account, profile }) {
      const userId = user.id ?? "unknown";
      try {
        await auditLog({
          entityType: "User",
          entityId: userId,
          action: "AUTH_SIGN_IN",
          actor: userId,
          actorType: "RECIPIENT",
          afterValue: {
            provider: account?.provider ?? "unknown",
            newUser: Boolean(account),
          },
          description: "Signed in",
        });
      } catch {}
      authLogger.info(
        { userId, provider: account?.provider ?? "unknown" },
        "auth_sign_in",
      );

      if (account?.provider !== "hackclub") return;
      try {
        const p = profile as Record<string, unknown>;
        const identity =
          p.identity && typeof p.identity === "object"
            ? (p.identity as Record<string, unknown>)
            : null;
        const str = (v: unknown): string | null =>
          typeof v === "string" && v ? v : null;
        const data: Record<string, unknown> = {};
        const take = (key: string, value: unknown) => {
          const s = str(value);
          if (s) data[key] = s;
        };
        take("slackId", p.slack_id ?? identity?.slack_id);
        take("displayName", identity?.display_name);
        take("firstName", p.given_name ?? identity?.first_name);
        take("lastName", p.family_name ?? identity?.last_name);
        take(
          "verificationStatus",
          p.verification_status ?? identity?.verification_status,
        );
        const birthdate = str(p.birthdate) ?? str(identity?.birthday);
        if (birthdate) data.birthdate = new Date(birthdate);
        const address =
          p.address && typeof p.address === "object"
            ? (p.address as Record<string, unknown>)
            : null;
        const addresses = identity?.addresses;
        const primaryAddress = Array.isArray(addresses)
          ? ((addresses.find(
              (a) =>
                typeof a === "object" &&
                a !== null &&
                (a as Record<string, unknown>).primary === true,
            ) ?? addresses[0]) as Record<string, unknown> | undefined)
          : undefined;
        {
          const parts = splitStreetAddress(
            str(address?.street_address) ?? str(primaryAddress?.line_1),
            str(address?.extended_address) ?? str(primaryAddress?.line_2),
          );
          take("addressLine1", parts.line1);
          take("addressLine2", parts.line2);
        }
        take("addressCity", address?.locality ?? primaryAddress?.city);
        take("addressState", address?.region ?? primaryAddress?.state);
        take("addressPostal", address?.postal_code ?? primaryAddress?.postal_code);
        take("addressCountry", address?.country ?? primaryAddress?.country);
        const yswsEligible =
          typeof p.ysws_eligible === "boolean"
            ? p.ysws_eligible
            : typeof identity?.ysws_eligible === "boolean"
              ? identity.ysws_eligible
              : null;
        if (yswsEligible !== null) data.yswsEligible = yswsEligible;
        const emailVerified = p.email_verified === true;
        if (emailVerified) data.emailVerified = new Date();
        if (Object.keys(data).length === 0) return;
        await prisma.user.update({ where: { id: user.id }, data });
      } catch (e) {
        authLogger.warn(
          { userId: user.id, err: e instanceof Error ? e.message : String(e) },
          "post_signin_profile_refresh_failed",
        );
      }
    },

    async signOut(event) {
      const token =
        "token" in event && event.token
          ? event.token
          : ({ id: undefined, jti: undefined } as { id?: string; jti?: string });
      const jti = typeof token.jti === "string" ? token.jti : undefined;
      const userId = typeof token.id === "string" ? token.id : "unknown";
      const revoked = await revokeSession(jti);
      authLogger.info({ userId, jti: jti ?? undefined, revoked }, "auth_sign_out");
      try {
        await auditLog({
          entityType: "User",
          entityId: userId,
          action: "AUTH_SIGN_OUT",
          actor: userId,
          actorType: "RECIPIENT",
          afterValue: { sessionRevoked: revoked },
          description: revoked
            ? "Signed out; session revoked server-side"
            : "Signed out; session could not be revoked (see logs)",
        });
      } catch {}
    },
  },
});

export const { auth, signIn, signOut } = authResult;

export const authProviders = providers;

async function logAuthHandlerFailure(
  req: NextRequest,
  pending: Promise<Response>,
): Promise<Response> {
  const res = await pending;
  const location = res.headers.get("location");
  const authError = location ? new URL(location, "http://localhost").searchParams.get("error") : null;
  if (res.status >= 400 || authError) {
    const { ip, userAgent } = await getClientInfo(req);
    authLogger.warn(
      {
        path: new URL(req.url).pathname,
        status: res.status,
        error: authError ?? undefined,
        ip,
        userAgent,
      },
      "auth_handler_failure",
    );
  }
  return res;
}

export const handlers: Record<"GET" | "POST", (req: NextRequest) => Promise<Response>> = {
  GET: (req: NextRequest) => logAuthHandlerFailure(req, authResult.handlers.GET(req)),
  POST: (req: NextRequest) => logAuthHandlerFailure(req, authResult.handlers.POST(req)),
};
