import NextAuth from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { AdapterUser, AdapterAccount } from "@auth/core/adapters";
import type { OIDCConfig } from "@auth/core/providers/oauth";
import { prisma } from "@/lib/prisma";
import { JWT_MAX_AGE_DAYS } from "@/lib/constants";

const prismaAdapter = PrismaAdapter(prisma);

const providers = [
  {
    id: "hackclub",
    name: "Hack Club",
    type: "oidc",
    issuer: "https://auth.hackclub.com",
    // safe ONLY while hackclub is the sole provider and emails are verified in
    // profile(); the guard below enforces the sole-provider assumption.
    allowDangerousEmailAccountLinking: true,
    clientId: process.env.AUTH_HCA_CLIENT_ID,
    clientSecret: process.env.AUTH_HCA_CLIENT_SECRET,
    authorization: {
      params: { scope: "openid profile email name slack_id" },
    },
    token: "https://auth.hackclub.com/oauth/token",
    userinfo: "https://auth.hackclub.com/api/v1/me",
    profile(profile) {
      const p = profile as Record<string, unknown>;
      const sub = typeof p.sub === "string" && p.sub ? p.sub : null;
      if (!sub) {
        throw new Error("OIDC profile missing subject claim (sub)");
      }
      const emailVerified = p.email_verified === true;
      return {
        id: sub,
        name: (p.name as string) ?? null,
        email: emailVerified ? ((p.email as string) ?? null) : null,
        emailVerified: emailVerified ? new Date() : null,
        image: (p.avatar as string) ?? (p.picture as string) ?? null,
        slackId: (p.slack_id as string) ?? null,
        hcaId: sub,
      };
    },
  } satisfies OIDCConfig<Record<string, unknown>>,
];

if (providers.length !== 1 || providers[0]?.id !== "hackclub") {
  throw new Error(
    "allowDangerousEmailAccountLinking is unsafe: hackclub must be the only auth provider.",
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: {
    ...prismaAdapter,
    async createUser(user) {
      return (await prisma.user.create({
        data: {
          name: user.name ?? null,
          email: user.email ?? null,
          image: user.image ?? null,
          emailVerified: user.emailVerified ?? null,
          slackId: (user as { slackId?: string }).slackId ?? null,
          hcaId: (user as { hcaId?: string }).hcaId ?? null,
        },
      })) as unknown as AdapterUser;
    },
    async updateUser(user) {
      // don't null out fields missing from a partial update
      const data: Record<string, unknown> = {};
      if (user.name !== undefined) data.name = user.name;
      if (user.email !== undefined) data.email = user.email;
      if (user.image !== undefined) data.image = user.image;
      if (user.emailVerified !== undefined) data.emailVerified = user.emailVerified;
      const extra = user as { slackId?: string | null; hcaId?: string | null };
      if (extra.slackId !== undefined) data.slackId = extra.slackId;
      if (extra.hcaId !== undefined) data.hcaId = extra.hcaId;
      return (await prisma.user.update({
        where: { id: user.id! },
        data,
      })) as unknown as AdapterUser;
    },
    // JWT sessions never read these back, so don't persist provider tokens at
    // rest (a DB dump can't leak live Hack Club tokens). Hackatime's token is
    // written+encrypted directly in lib/hackatime, not here.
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
  // Behind Caddy in production; remove if ever exposed directly.
  trustHost: true,
  providers,
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        const slackId = (user as { slackId?: string | null }).slackId;
        if (slackId !== undefined) token.slackId = slackId;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string;
      }
      if (session.user) {
        session.user.slackId = (token.slackId as string | null | undefined) ?? null;
      }
      return session;
    },
  },
  events: {
    // OAuth sign-ins don't run updateUser, so refresh profile fields here
    async signIn({ user, account, profile }) {
      if (account?.provider !== "hackclub") return;
      try {
        const p = profile as Record<string, unknown>;
        const slackId = typeof p.slack_id === "string" ? p.slack_id : null;
        const emailVerified = p.email_verified === true ? new Date() : null;
        if (!slackId && !emailVerified) return;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            ...(slackId ? { slackId } : {}),
            ...(emailVerified ? { emailVerified } : {}),
          },
        });
      } catch (e) {
        console.warn("[auth] post-signIn profile refresh failed:", e);
      }
    },
  },
});
