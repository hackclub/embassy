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

/**
 * SECURITY INVARIANT — `hackclub` must remain the ONLY auth provider.
 * ==========================================================
 * `allowDangerousEmailAccountLinking` (below) tells Auth.js: when an incoming
 * profile's email matches an existing `User` row that has no `Account` for
 * this provider, silently attach the new provider identity to that row instead
 * of erroring.
 *
 * With one provider that is a no-op — every row in this app was created by that
 * same verified provider, so the matching row is necessarily the signer's own.
 * Add a second provider and it stops being one: *every* later sign-in becomes an
 * account-takeover oracle for any email the new provider asserts without
 * having verified it. The attacker signs in with a provider account they own
 * whose email is the victim's; the victim is signed out of that account row.
 *
 * Before adding a provider, all of the following must be true:
 *   1. Delete `allowDangerousEmailAccountLinking`.
 *   2. Implement identity linking explicitly: sign in with hackclub first, then
 *      link the second identity in an authenticated, audited step that proves
 *      control of the existing account (re-auth, not an email assertion).
 *   3. Update `tests/auth-provider-invariant.test.ts`, which fails CI if this
 *      ever stops being a one-element list.
 *
 * The array below is typed as a 1-tuple so adding a second element is a *type*
 * error, not a runtime surprise.
 */
const providers: [OIDCConfig<Record<string, unknown>>] = [
  {
    id: "hackclub",
    name: "Hack Club",
    type: "oidc",
    issuer: "https://auth.hackclub.com",
    // Safe only while hackclub is the sole provider. See the invariant above:
    // this must be deleted in the same commit that adds a second provider.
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
        // Community handle for the leaderboard and raffle entries: the name the
        // maker chose to be known by (HCA Slack handle). NEVER fall back to
        // `p.name` — that is the same claim as `name` above and can hold a
        // legal name, and `displayName` is rendered to every signed-in maker on
        // /me/leaderboard and frozen into RaffleDraw.entries. Having no handle
        // is strictly better than publishing a legal name.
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

// Belt to the 1-tuple's braces: a widened array type must still fail loudly at
// boot rather than silently enabling account linking.
if (providers.length !== 1 || providers[0]?.id !== "hackclub") {
  throw new Error(
    "allowDangerousEmailAccountLinking is unsafe: hackclub must be the only auth provider.",
  );
}

// --- Server-side session revocation ---------------------------------------
//
// Sessions are JWTs: the cookie is the entire session, so `signOut` (which only
// clears the cookie) leaves a stolen copy valid for the full 30 days. There is
// no `sessionVersion` column on User to bump, so revocation lives in Redis,
// keyed by a per-session id minted at sign-in and carried as the JWT `jti`.

const REVOKED_PREFIX = "auth:revoked:";
// One TTL, one session lifetime: an entry can never outlive the JWT it names,
// so nothing has to be swept.
const REVOCATION_TTL_SECONDS = JWT_MAX_AGE_DAYS * 24 * 60 * 60;

// Auth.js mints no `jti` of its own; this is our value, hex so it is a safe
// Redis key fragment.
const JTI_RE = /^[0-9a-f]{32}$/;

function newSessionId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Revoke one session by its id. Returns false when the revocation could not be
 * recorded (Redis down) — the caller logs, and `signOut` still clears the
 * cookie, so the failure is visible rather than silent.
 */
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

/**
 * Fails *open* if Redis is unreachable: the alternative is that a Redis blip
 * signs every maker out, which converts an infrastructure fault into a total
 * outage and trains people to ignore outage-shaped errors. Every failure to
 * check is logged at `error` so the gap is never invisible.
 */
async function isSessionRevoked(jti: string | undefined): Promise<boolean> {
  // No id means a token minted before this shipped: there is no handle to
  // revoke it by, so it rides out its remaining (already shrinking) lifetime.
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
          // Encrypted at rest, same as the update path above. See
          // USER_PII_FIELDS in lib/encryption.ts for why birthdate is not here.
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
      // HCA identity fields are encrypted at rest (lib/encryption.ts).
      //
      // encryptIfPlaintext rather than encryptPII: a partial update that echoes a
      // field back would otherwise re-encrypt an already-encrypted value into a
      // nested envelope that decrypts to garbage. This is the only thing standing
      // between a normal profile update and unreadable PII.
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
        // A stable, per-session handle. Everything above can only clear a
        // cookie; this is what makes the session revocable server-side.
        token.jti = newSessionId();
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

      // Revoked check runs on every decode, not just at sign-in: returning null
      // here makes Auth.js discard the session and clean the cookie, so a
      // copied cookie stops working everywhere (proxy included) the moment it
      // is revoked, rather than at its 30 day expiry.
      if (await isSessionRevoked(token.jti)) {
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
    // OAuth sign-ins don't run updateUser, so refresh profile fields here
    async signIn({ user, account, profile }) {
      const userId = user.id ?? "unknown";
      // Signed in: audited before anything else in this handler can fail, and
      // before the provider check, so no successful sign-in goes unrecorded.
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
      } catch {
        // never fail a sign-in over an audit write
      }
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
        // Only overwrite with present values: a sign-in without the
        // widened scopes must never wipe stored identity.
        const take = (key: string, value: unknown) => {
          const s = str(value);
          if (s) data[key] = s;
        };
        take("slackId", p.slack_id ?? identity?.slack_id);
        // Refresh the community handle when the identity carries one; take() only
        // overwrites with present values, so a sign-in without it never wipes
        // the stored handle. `p.name` is deliberately not a fallback here — see
        // the note on `displayName` in the profile mapper above.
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
        // Split a multi-line HCA street address across the two columns.
        //
        // HCA's OIDC `address.street_address` is free text and routinely carries
        // "123 Example St\nApt 4B" for US addresses. `Address (Line 1)` is a
        // one-line field in Unified, so storing the whole string there ships an
        // embedded newline into a single-line column and leaves Line 2 empty.
        // Confirmed on our own dev data, not inferred (OPEN_QUESTIONS Q26).
        //
        // This mirrors what hackclub/beest's Airtable sync does, which is the
        // closest working reference we have.
        //
        // Split at write time rather than at push time on purpose: the push is
        // the last place a value can be papered over, and doing it there would
        // leave every stored row malformed for the next reader. `take` still
        // means "only overwrite with a present value", so a sign-in without an
        // address never wipes what is stored.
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

    /**
     * Fires for every Auth.js sign-out — the `/api/auth/signout` confirm page
     * and `/api/logout` alike — with the decoded token, which is the only place
     * the `jti` of the session being ended is available.
     *
     * Clearing the cookie is not revocation: the JWT stays cryptographically
     * valid until it expires, so a copy taken before logout keeps working for
     * up to 30 days. The jti goes into the Redis set the `jwt` callback checks,
     * which is what makes logout mean something server-side.
     */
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
      } catch {
        // never fail a sign-out over an audit write
      }
    },
  },
});

export const { auth, signIn, signOut } = authResult;

/**
 * Exported only so `tests/auth-provider-invariant.test.ts` can assert the
 * single-provider invariant in CI rather than trusting a comment. Do not spread
 * it into another provider list — that is the hazard the invariant is about.
 */
export const authProviders = providers;

/**
 * Auth.js swallows provider and CSRF failures into an error *redirect*
 * (`?error=Callback`, `?error=OAuthAccountNotLinked`) or a 4xx, so a failed
 * sign-in leaves no trace of its own. Watch both shapes here. Pino only: these
 * are unauthenticated, and an AuditLog row per attempt is a write amplifier.
 */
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
