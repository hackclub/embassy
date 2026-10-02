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
    // Safe only while hackclub is the sole provider (guarded below).
    allowDangerousEmailAccountLinking: true,
    clientId: process.env.AUTH_HCA_CLIENT_ID,
    clientSecret: process.env.AUTH_HCA_CLIENT_SECRET,
    authorization: {
      // HQ scopes: this app holds HQ-level trust, so address/phone/birthdate
      // are granted. profile() stores what HCA returns and leaves the rest
      // null — a sign-in without a scope never wipes stored identity.
      params: { scope: "openid profile email name slack_id verification_status phone birthdate address" },
    },
    token: "https://auth.hackclub.com/oauth/token",
    // Use the standard OIDC userinfo (discovery default). /api/v1/me is the
    // REST API: wrong shape (no `sub`) and a different token audience, so the
    // callback fails when it's set as the OIDC userinfo endpoint.
    profile(profile) {
      const p = profile as Record<string, unknown>;
      const identity =
        p.identity && typeof p.identity === "object"
          ? (p.identity as Record<string, unknown>)
          : null;
      // OIDC userinfo shape and the /api/v1/me identity shape differ;
      // accept either. HCA data is final: never guess, null when absent.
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
        // Community handle for the leaderboard: the HCA Slack name, never a
        // legal name. OIDC `name` is only the fallback — where the two differ,
        // display_name is the one the maker chose to be known by.
        displayName:
          str(identity?.display_name) ?? str(p.name) ?? null,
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

export const { handlers, auth, signIn, signOut } = NextAuth({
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
          firstName: extra.firstName ?? null,
          lastName: extra.lastName ?? null,
          birthdate: extra.birthdate ? new Date(extra.birthdate) : null,
          addressLine1: extra.addressLine1 ?? null,
          addressLine2: extra.addressLine2 ?? null,
          addressCity: extra.addressCity ?? null,
          addressState: extra.addressState ?? null,
          addressPostal: extra.addressPostal ?? null,
          addressCountry: extra.addressCountry ?? null,
          verificationStatus: extra.verificationStatus ?? null,
          yswsEligible: extra.yswsEligible ?? null,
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
      if (extra.firstName !== undefined) data.firstName = extra.firstName;
      if (extra.lastName !== undefined) data.lastName = extra.lastName;
      if (extra.birthdate !== undefined)
        data.birthdate = extra.birthdate ? new Date(extra.birthdate) : null;
      if (extra.addressLine1 !== undefined) data.addressLine1 = extra.addressLine1;
      if (extra.addressLine2 !== undefined) data.addressLine2 = extra.addressLine2;
      if (extra.addressCity !== undefined) data.addressCity = extra.addressCity;
      if (extra.addressState !== undefined) data.addressState = extra.addressState;
      if (extra.addressPostal !== undefined) data.addressPostal = extra.addressPostal;
      if (extra.addressCountry !== undefined) data.addressCountry = extra.addressCountry;
      if (extra.verificationStatus !== undefined)
        data.verificationStatus = extra.verificationStatus;
      if (extra.yswsEligible !== undefined) data.yswsEligible = extra.yswsEligible;
      return (await prisma.user.update({
        where: { id: user.id! },
        data,
      })) as unknown as AdapterUser;
    },
    // JWT sessions never read these back: don't persist provider tokens at rest.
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
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id;
        const slackId = (user as { slackId?: string | null }).slackId;
        if (slackId !== undefined) token.slackId = slackId;
        // Seed the claim from the row the adapter already read for this
        // sign-in, and mark it established. This is what lets every later
        // request skip the lookup below.
        const seeded = (user as { discoverySource?: string | null }).discoverySource;
        if (seeded !== undefined) {
          token.discoverySource = seeded;
          token.discoverySourceChecked = true;
        }
      }
      // Self-heal: the welcome answer may have landed (welcome page, another
      // tab) after this cookie was issued.
      //
      // This used to be `if (!token.discoverySource)`, which meant every maker
      // who had not yet answered paid a DB round trip on *every* auth() call —
      // twice per page view, since the proxy and the page each decode the
      // session. Instead we read only when the claim has never been
      // established, or when the client explicitly asked for a session refresh.
      // The welcome form does exactly that (`session.update()`) immediately
      // after saving its answer, which is what re-issues the cookie and opens
      // the proxy gate — so the cross-tab heal is preserved, just paid for once
      // per answer rather than once per request.
      if (
        token.id &&
        (token.discoverySourceChecked !== true || trigger === "update")
      ) {
        const row = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { discoverySource: true },
        });
        token.discoverySource = row?.discoverySource ?? null;
        token.discoverySourceChecked = true;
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
    // OAuth sign-ins don't run updateUser, so refresh profile fields here
    async signIn({ user, account, profile }) {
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
        // Only overwrite with present values: a sign-in without the
        // widened scopes must never wipe stored identity.
        const take = (key: string, value: unknown) => {
          const s = str(value);
          if (s) data[key] = s;
        };
        take("slackId", p.slack_id ?? identity?.slack_id);
        // Refresh the community handle when the identity carries one; take()
        // only overwrites with present values, so a sign-in without it never
        // wipes the stored name.
        take("displayName", identity?.display_name ?? p.name);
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
        take("addressLine1", address?.street_address ?? primaryAddress?.line_1);
        take("addressLine2", address?.extended_address ?? primaryAddress?.line_2);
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
        console.warn("[auth] post-signIn profile refresh failed:", e);
      }
    },
  },
});
