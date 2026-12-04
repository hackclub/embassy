import NextAuth from "next-auth";
import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import type { Adapter, AdapterUser, AdapterAccount } from "@auth/core/adapters";
import type { OIDCConfig } from "@auth/core/providers/oauth";
import { prisma } from "@/lib/prisma";
import { splitStreetAddress } from "@/lib/split-street-address";
import { JWT_MAX_AGE_DAYS } from "@/lib/constants";
import { redis } from "@/lib/redis";
import { auditLog } from "@/lib/audit";
import { getClientInfo } from "@/lib/request-id";
import { createLogger } from "@/lib/logger";
import { encryptIfPlaintext, encryptPIIFields, USER_PII_FIELDS } from "@/lib/encryption";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";
import { resolveHcaBaseScopes, resolveHcaExtendedScopes } from "@/lib/hca-scopes";
import {
  enqueueChannelInvite,
  sendChannelInviteNow,
} from "@/lib/services/slack-channel-invite.service";
import { attachReferral, referralCookieName } from "@/lib/referrals";

// Auth.js's Prisma adapter does not support Prisma 7, so implement the contract directly.
function EmbassyPrismaAdapter(): Adapter {
  const toAdapterUser = (u: {
    id: string;
    name: string | null;
    email: string | null;
    emailVerified: Date | null;
    image: string | null;
  }): AdapterUser => ({
    id: u.id,
    name: u.name,
    email: u.email!,
    emailVerified: u.emailVerified,
    image: u.image,
  });

  return {
    async createUser(data) {
      const created = await prisma.user.create({
        data: {
          name: data.name ?? null,
          email: data.email,
          emailVerified: data.emailVerified ?? null,
          image: data.image ?? null,
        },
      });
      return toAdapterUser(created);
    },
    async getUser(id) {
      const found = await prisma.user.findUnique({ where: { id } });
      return found ? toAdapterUser(found) : null;
    },
    async getUserByEmail(email) {
      const found = await prisma.user.findUnique({ where: { email } });
      return found ? toAdapterUser(found) : null;
    },
    async getUserByAccount({ provider, providerAccountId }) {
      try {
        const link = await prisma.account.findUnique({
          where: { provider_providerAccountId: { provider, providerAccountId } },
          include: { user: true },
        });
        return link ? toAdapterUser(link.user) : null;
      } catch (e) {
        // Auth.js truncates Prisma's error, so log the full arguments.
        authLogger.error(
          {
            prismaArgs: JSON.stringify({ provider, providerAccountId }),
            // connection failures leave e.message empty; code and meta carry the cause.
            prismaCode:
              typeof (e as { code?: unknown })?.code === "string"
                ? (e as { code: string }).code
                : undefined,
            prismaMeta: (e as { meta?: unknown })?.meta,
            prismaFullMessage: e instanceof Error ? e.message : String(e),
          },
          "adapter_getUserByAccount_debug",
        );
        throw e;
      }
    },
    async updateUser(data) {
      const updated = await prisma.user.update({
        where: { id: data.id! },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.email !== undefined ? { email: data.email } : {}),
          ...(data.emailVerified !== undefined ? { emailVerified: data.emailVerified } : {}),
          ...(data.image !== undefined ? { image: data.image } : {}),
        },
      });
      return toAdapterUser(updated);
    },
    async linkAccount(account) {
      await prisma.account.create({
        data: {
          userId: account.userId,
          type: account.type,
          provider: account.provider,
          providerAccountId: account.providerAccountId,
          refresh_token: account.refresh_token ?? null,
          access_token: account.access_token ?? null,
          expires_at: account.expires_at ?? null,
          token_type: account.token_type ?? null,
          scope: account.scope ?? null,
          id_token: account.id_token ?? null,
          session_state:
            typeof account.session_state === "string" ? account.session_state : null,
        },
      });
    },
    async createSession(data) {
      const created = await prisma.session.create({ data });
      return {
        sessionToken: created.sessionToken,
        userId: created.userId,
        expires: new Date(Date.now() + JWT_MAX_AGE_DAYS * 24 * 60 * 60 * 1000),
      };
    },
    async getSessionAndUser(sessionToken) {
      const found = await prisma.session.findUnique({
        where: { sessionToken },
        include: { user: true },
      });
      if (!found) return null;
      return {
        session: {
          sessionToken: found.sessionToken,
          userId: found.userId,
          expires: new Date(Date.now() + JWT_MAX_AGE_DAYS * 24 * 60 * 60 * 1000),
        },
        user: toAdapterUser(found.user),
      };
    },
    async updateSession(data) {
      const updated = await prisma.session.update({
        where: { sessionToken: data.sessionToken },
        data: { userId: data.userId },
      });
      return {
        sessionToken: updated.sessionToken,
        userId: updated.userId,
        expires: new Date(Date.now() + JWT_MAX_AGE_DAYS * 24 * 60 * 60 * 1000),
      };
    },
    async deleteSession(sessionToken) {
      await prisma.session.delete({ where: { sessionToken } });
    },
    async createVerificationToken(data) {
      await prisma.verificationToken.create({ data });
      return data;
    },
    async useVerificationToken({ identifier, token }) {
      try {
        const found = await prisma.verificationToken.delete({
          where: { identifier_token: { identifier, token } },
        });
        return { identifier: found.identifier, token: found.token, expires: found.expires };
      } catch {
        return null;
      }
    },
  };
}

const prismaAdapter = EmbassyPrismaAdapter();
const authLogger = createLogger({ component: "auth" });

export function hcaScopes(): string {
  return resolveHcaBaseScopes(process.env.AUTH_HCA_SCOPES);
}

export function hcaExtendedScopes(): string {
  return resolveHcaExtendedScopes(process.env.AUTH_HCA_SCOPES);
}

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
      // a client only accepts scopes it was granted; missing claims are nulled below.
      params: { scope: hcaScopes() },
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
        phoneNumber:
          str(p.phone_number) ?? str(identity?.phone_number) ?? str(identity?.phone) ?? null,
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

// the JWT iat against this epoch is the only way to sign every user out at once.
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
    return true;
  }
}

async function isSessionSuperseded(iat: number | undefined): Promise<boolean> {
  if (typeof iat !== "number" || !Number.isFinite(iat)) return false;
  return iat < (await currentSessionEpochSeconds());
}

async function emailBelongsToAnotherIdentity(
  email: string,
  providerAccountId: string,
): Promise<boolean> {
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { hcaId: true },
  });
  return Boolean(existing?.hcaId && existing.hcaId !== providerAccountId);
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
        phoneNumber?: string | null;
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
          phoneNumber: await encryptIfPlaintext(extra.phoneNumber),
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
        phoneNumber?: string | null;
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
      if (extra.phoneNumber !== undefined)
        data.phoneNumber = await encryptIfPlaintext(extra.phoneNumber);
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
  pages: {
    // skip Auth.js's chooser; this app has one provider.
    signIn: "/auth/signin",
  },
  // fail at boot rather than surfacing ?error=Configuration; skipped under test.
  ...(() => {
    if (process.env.NODE_ENV === "test") return {};
    if (process.env.NEXT_PHASE === "phase-production-build") return {};
    if (!process.env.AUTH_HCA_CLIENT_ID?.trim()) {
      throw new Error(
        "AUTH_HCA_CLIENT_ID is not set, the Hack Club OAuth callback cannot succeed without it.",
      );
    }
    if (!process.env.AUTH_HCA_CLIENT_SECRET?.trim()) {
      throw new Error(
        "AUTH_HCA_CLIENT_SECRET is not set, the Hack Club OAuth callback cannot succeed without it.",
      );
    }
    return {};
  })(),
  providers,
  // debug surfaces provider errors; production keeps them out of responses.
  debug: process.env.NODE_ENV !== "production",
  callbacks: {
    async signIn({ user, account }) {
      // fail open on lookup errors, like the jwt callback
      try {
        const identifiers = [
          ...(user.id ? [{ id: user.id }] : []),
          ...(user.email ? [{ email: user.email }] : []),
        ];
        const row = identifiers.length
          ? await prisma.user.findFirst({
              where: { OR: identifiers, bannedAt: { not: null } },
              select: { id: true },
            })
          : null;
        if (row) return false;
      } catch (error) {
        authLogger.error(
          { err: error instanceof Error ? error.message : String(error) },
          "ban_lookup_failed",
        );
      }
      // the identity check fails closed: an error here must not link accounts
      if (account?.provider === "hackclub" && user.email) {
        const mismatch = await emailBelongsToAnotherIdentity(
          user.email,
          account.providerAccountId,
        ).catch(() => true);
        if (mismatch) {
          authLogger.warn({ userId: user.id }, "rejected_identity_mismatch");
          return false;
        }
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.jti = newSessionId();
        const slackId = (user as { slackId?: string | null }).slackId;
        if (slackId !== undefined) token.slackId = slackId;
      }
      // read discoverySource live, or a stale token loops through /welcome.
      // fail open so a DB blip does not sign everyone out.
      if (token.id) {
        try {
          const row = await prisma.user.findUnique({
            where: { id: token.id as string },
            select: { discoverySource: true, bannedAt: true },
          });
          if (row?.bannedAt) {
            authLogger.warn({ userId: token.id }, "rejected_banned_user");
            return null;
          }
          token.discoverySource = row?.discoverySource ?? null;
        } catch (e) {
          authLogger.error(
            { err: e instanceof Error ? e.message : String(e) },
            "discovery_source_lookup_failed",
          );
        }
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
    async signIn({ user, account, profile, isNewUser }) {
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
        take(
          "phoneNumber",
          p.phone_number ?? identity?.phone_number ?? identity?.phone,
        );
        const yswsEligible =
          typeof p.ysws_eligible === "boolean"
            ? p.ysws_eligible
            : typeof identity?.ysws_eligible === "boolean"
              ? identity.ysws_eligible
              : null;
        if (yswsEligible !== null) data.yswsEligible = yswsEligible;
        const emailVerified = p.email_verified === true;
        if (emailVerified) data.emailVerified = new Date();
        if (Object.keys(data).length > 0) {
          await prisma.user.update({
            where: { id: user.id },
            data: await encryptPIIFields(data, USER_PII_FIELDS),
          });
        }
      } catch (e) {
        authLogger.warn(
          { userId: user.id, err: e instanceof Error ? e.message : String(e) },
          "post_signin_profile_refresh_failed",
        );
      }
      // auth.js keeps the email from first sign-up; its own update so a unique clash skips only this
      try {
        const claims = profile as Record<string, unknown>;
        const identity =
          claims.identity && typeof claims.identity === "object"
            ? (claims.identity as Record<string, unknown>)
            : null;
        const verified = claims.email_verified === true || identity?.email_verified === true;
        const freshEmail = [claims.email, identity?.primary_email].find(
          (value): value is string => typeof value === "string" && value.length > 0,
        );
        if (verified && freshEmail && user.id && freshEmail !== user.email) {
          await prisma.user.update({ where: { id: user.id }, data: { email: freshEmail } });
        }
      } catch (error) {
        authLogger.warn(
          { userId: user.id, err: error instanceof Error ? error.message : String(error) },
          "post_signin_email_refresh_failed",
        );
      }
      if (isNewUser && user.id) {
        try {
          await enqueueChannelInvite(user.id);
          const invite = await sendChannelInviteNow(user.id);
          if (invite.error) {
            authLogger.warn(
              { userId: user.id, err: invite.error },
              "channel_invite_send_failed",
            );
          }
        } catch (e) {
          authLogger.warn(
            { userId: user.id, err: e instanceof Error ? e.message : String(e) },
            "channel_invite_autoqueue_failed",
          );
        }
      }
      if (isNewUser && user.id) {
        try {
          await attachReferralOnSignUp(user.id);
        } catch (error) {
          authLogger.warn(
            {
              userId: user.id,
              err: error instanceof Error ? error.message : String(error),
            },
            "referral_attach_failed",
          );
        }
      }
      if (user.id) {
        try {
          await queueConsentDmOnSignIn(user.id);
        } catch (e) {
          authLogger.warn(
            { userId: user.id, err: e instanceof Error ? e.message : String(e) },
            "consent_dm_autoqueue_failed",
          );
        }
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

export const { auth, signIn, signOut, unstable_update } = authResult;

export const authProviders = providers;

// auto-queue the consent DM for Slack-linked sign-ins; the cron drain sends it.
async function queueConsentDmOnSignIn(userId: string): Promise<void> {
  if (!isSlackOutreachEnabled()) return;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { slackId: true },
  });
  if (!user?.slackId?.trim()) return;
  await prisma.slackOutreach.createMany({
    data: [{ userId }],
    skipDuplicates: true,
  });
}

async function attachReferralOnSignUp(userId: string): Promise<void> {
  const cookieStore = await cookies();
  const code = cookieStore.get(referralCookieName)?.value;
  if (!code) return;
  const result = await attachReferral({ referredUserId: userId, code });
  authLogger.info(
    {
      userId,
      attached: result.attached,
      reason: result.attached ? undefined : result.reason,
    },
    "referral_attach",
  );
  if (!result.attached) return;
  // best effort: a leftover cookie only prefills the welcome form, which skips referred users
  try {
    cookieStore.delete(referralCookieName);
  } catch {}
}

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
