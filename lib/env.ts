import { z } from "zod";
import { imagePublicBase } from "./r2-public-url";

/**
 * Values that must never be accepted as a live secret.
 *
 * These are the literals that ship in .env.example or appear in READMEs. The
 * .env.example AUTH_SECRET is "generate-with-openssl-rand-base64-32" -- 36
 * characters -- so a bare z.string().min(32) accepts it. An operator who copies
 * the example, fills in every other field and deploys is running on a
 * publicly-known JWE key, at which point every session cookie in the deployment
 * is forgeable.
 */
const PLACEHOLDER_RE =
  /^(generate|placeholder|changeme|change[-_ ]?me|secret|password|passwd|your|example|sample|dummy|todo|fake|replace|insert|xxx+)/i;

/** Bytes of real entropy a secret must carry. `openssl rand -base64 32`. */
const SECRET_MIN_BYTES = 32;

function secretValueBytes(value: string): number {
  const trimmed = value.trim();
  // Long hex secrets are as good as base64; measure the decoded length.
  if (/^[0-9a-f]+$/i.test(trimmed) && trimmed.length % 2 === 0) {
    return trimmed.length / 2;
  }
  // Buffer.from(_, "base64") silently skips characters it does not recognise, so
  // a non-base64 string would decode to a plausible-looking short length. Only
  // trust the decoded length when the value round-trips as canonical base64;
  // otherwise fall back to its raw byte length.
  const decoded = Buffer.from(trimmed, "base64");
  const canonical =
    decoded.toString("base64").replace(/=+$/, "") === trimmed.replace(/=+$/, "");
  return canonical ? decoded.length : Buffer.byteLength(trimmed);
}

/**
 * A secret that must be genuinely random, not merely long.
 *
 * Rejects placeholder-shaped values and anything carrying less than
 * SECRET_MIN_BYTES of entropy. Apply this to every credential we generate
 * ourselves rather than checking length alone -- a length check is not a
 * security check.
 */
function secret(label: string, minBytes: number = SECRET_MIN_BYTES) {
  return z.string().superRefine((raw, ctx) => {
    const value = raw.trim();
    if (!value) {
      ctx.addIssue({ code: "custom", message: `${label} must not be empty.` });
      return;
    }
    if (PLACEHOLDER_RE.test(value)) {
      ctx.addIssue({
        code: "custom",
        message: `${label} still holds a placeholder value. Generate a real one with \`openssl rand -base64 32\`.`,
      });
      return;
    }
    const bytes = secretValueBytes(value);
    if (bytes < minBytes) {
      ctx.addIssue({
        code: "custom",
        message: `${label} must carry at least ${minBytes} bytes of entropy (got ${bytes}). Generate one with \`openssl rand -base64 32\`.`,
      });
    }
  });
}

/**
 * A credential whose format and length are chosen by a third party (Ari,
 * Loops, Airtable, Cloudflare). An entropy floor would break the integration,
 * so only placeholder-shaped values are rejected.
 */
function externalCredential(label: string) {
  return z.string().superRefine((raw, ctx) => {
    const value = raw.trim();
    if (!value) {
      ctx.addIssue({ code: "custom", message: `${label} must not be empty.` });
      return;
    }
    if (PLACEHOLDER_RE.test(value)) {
      ctx.addIssue({
        code: "custom",
        message: `${label} still holds a placeholder value.`,
      });
    }
  });
}

/**
 * Symmetric key material for AES-GCM, base64-encoded.
 *
 * AES accepts exactly 16/24/32 bytes; anything else is a misconfiguration that
 * would otherwise surface as a runtime throw deep inside a request.
 */
function aesKeyBase64(
  label: string,
  { allowEmpty = false }: { allowEmpty?: boolean } = {},
) {
  return z.string().superRefine((raw, ctx) => {
    const value = raw.trim();
    if (!value) {
      if (!allowEmpty) {
        ctx.addIssue({ code: "custom", message: `${label} must not be empty.` });
      }
      return;
    }
    if (PLACEHOLDER_RE.test(value)) {
      ctx.addIssue({
        code: "custom",
        message: `${label} still holds a placeholder value. Generate one with \`openssl rand -base64 32\`.`,
      });
      return;
    }
    let bytes = 0;
    try {
      const decoded = Buffer.from(value, "base64");
      bytes =
        decoded.toString("base64").replace(/=+$/, "") === value.replace(/=+$/, "")
          ? decoded.length
          : 0;
    } catch {
      bytes = 0;
    }
    if (![16, 24, 32].includes(bytes)) {
      ctx.addIssue({
        code: "custom",
        message: `${label} must decode to 16, 24, or 32 bytes of base64 (got ${bytes}).`,
      });
    }
  });
}

const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().url(),

  // NextAuth. AUTH_SECRET derives the JWE key every session cookie is encrypted
  // with, so it is the one secret here whose compromise is total: there is no
  // second factor behind it.
  AUTH_SECRET: secret("AUTH_SECRET"),
  AUTH_URL: z.string().url(),
  AUTH_HCA_CLIENT_ID: z.string().min(1),
  AUTH_HCA_CLIENT_SECRET: secret("AUTH_HCA_CLIENT_SECRET", 16),

  // Superadmin bootstrap
  SUPERADMIN_EMAILS: z.string().default(""),

  // Redis
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),

  // AES-GCM key, base64, 16/24/32 bytes. Empty is tolerated at the schema level
  // so local dev and CI can boot; validateEnv() makes it fatal whenever a
  // feature that actually encrypts PII is enabled.
  PII_ENCRYPTION_KEY: aesKeyBase64("PII_ENCRYPTION_KEY", { allowEmpty: true }),

  // Hackatime OAuth
  AUTH_HACKATIME_CLIENT_ID: z.string().min(1).optional(),
  AUTH_HACKATIME_CLIENT_SECRET: secret("AUTH_HACKATIME_CLIENT_SECRET", 16).optional(),

  // Lapse OAuth (Authorization Code + PKCE, Embassy as third-party client)
  AUTH_LAPSE_CLIENT_ID: z.string().min(1).optional(),
  AUTH_LAPSE_CLIENT_SECRET: secret("AUTH_LAPSE_CLIENT_SECRET", 16).optional(),

  // Email
  EMAIL_PROVIDER: z.enum(["mailpit", "loops"]).default("mailpit"),
  MAILPIT_URL: z.string().url().default("http://127.0.0.1:8025"),
  EMAIL_FROM: z.string().email().optional(),
  LOOPS_API_KEY: externalCredential("LOOPS_API_KEY").optional(),
  LOOPS_TX_RECIPIENT_FORM_ID: z.string().optional(),

  // Sentry
  SENTRY_DSN: z.string().optional(),
  SENTRY_ORG: z.string().optional(),
  SENTRY_PROJECT: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),

  // Airtable mirror
  AIRTABLE_API_KEY: externalCredential("AIRTABLE_API_KEY").optional(),
  AIRTABLE_BASE_ID: z.string().optional(),
  // Off by default: when true, name/email columns are mirrored too.
  AIRTABLE_MIRROR_PII: z.string().optional(),

  // Feature flags
  FEATURE_EMAIL: z.string().default("false"),
  FEATURE_AIRTABLE: z.string().default("false"),
  FEATURE_RECIPIENT: z.string().default("true"),
  FEATURE_ARI: z.string().default("false"),

  // Ari review platform (https://github.com/hackclub/ari.js)
  ARI_PROGRAM_ID: z.string().optional(),
  ARI_SIGNING_SECRET: externalCredential("ARI_SIGNING_SECRET").optional(),
  ARI_WEBHOOK_SECRET: externalCredential("ARI_WEBHOOK_SECRET").optional(),

  // Cloudflare R2 (S3-compatible image uploads)
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: externalCredential("R2_SECRET_ACCESS_KEY").optional(),
  R2_BUCKET: z.string().optional(),
  // Blank means unset (see imagePublicBase).
  R2_PUBLIC_URL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().url().optional(),
  ),

  // Client-IP trust for rate limiting; see the production check in validateEnv().
  TRUST_PROXY: z.string().optional(),

  // Logging
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),

  // see lib/bypass.ts
  ADMIN_BYPASS: z.string().optional(),
});

export interface EnvValidation {
  ok: boolean;
  issues: string[];
}

export function validateEnv(): EnvValidation {
  const parsed = envSchema.safeParse(process.env);
  const issues: string[] = [];

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push(`${issue.path.join(".") || "(root)"}: ${issue.message}`);
    }
  }

  const isProduction = process.env.NODE_ENV === "production";
  const bypass = (process.env.ADMIN_BYPASS ?? "").trim().toLowerCase();
  if (isProduction && (bypass === "true" || bypass === "1" || bypass === "yes")) {
    issues.push(
      "ADMIN_BYPASS is set but NODE_ENV=production, the auth bypass must never be enabled in production.",
    );
  }

  const flagOn = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "true";

  const isLoopbackUrl = (raw: string): boolean => {
    try {
      const { hostname } = new URL(raw);
      return (
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname === "::1" ||
        hostname === "0.0.0.0"
      );
    } catch {
      return false;
    }
  };
  if (
    flagOn(process.env.FEATURE_AIRTABLE) &&
    !(process.env.AIRTABLE_API_KEY && process.env.AIRTABLE_BASE_ID)
  ) {
    issues.push("FEATURE_AIRTABLE=true but AIRTABLE_API_KEY/AIRTABLE_BASE_ID are missing.");
  }
  if (flagOn(process.env.FEATURE_EMAIL) && !(process.env.LOOPS_API_KEY || process.env.MAILPIT_URL)) {
    issues.push("FEATURE_EMAIL=true but no email provider is configured (LOOPS_API_KEY or MAILPIT_URL).");
  }
  if (flagOn(process.env.FEATURE_ARI)) {
    for (const key of ["ARI_PROGRAM_ID", "ARI_SIGNING_SECRET", "ARI_WEBHOOK_SECRET"] as const) {
      if (!process.env[key]) issues.push(`FEATURE_ARI=true but ${key} is missing.`);
    }
    for (const key of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const) {
      if (!process.env[key]) issues.push(`FEATURE_ARI=true but ${key} is missing (R2 hosts thumbnails).`);
    }
    const publicBase = imagePublicBase();
    if (!publicBase) {
      issues.push("FEATURE_ARI=true but no public image base: set R2_PUBLIC_URL or AUTH_URL.");
    } else if (isLoopbackUrl(publicBase)) {
      issues.push(
        isProduction
          ? "The public image base points at loopback; Ari cannot fetch thumbnails from it in production."
          : "The public image base points at loopback. Fine for local dev, but Ari cannot fetch thumbnails from it.",
      );
    }
  }

  // Any feature that writes encrypted PII needs the key. The schema previously
  // defaulted it to "" and validateEnv() had no opinion, so a production boot
  // with no key passed startup and then hard-failed inside encryptPII on the
  // first write -- or, worse, read legacy plaintext back and rendered it as the
  // recipient's own address.
  const needsPIIKey =
    flagOn(process.env.FEATURE_RECIPIENT) ||
    Boolean(process.env.AUTH_HACKATIME_CLIENT_ID) ||
    Boolean(process.env.AUTH_LAPSE_CLIENT_ID);
  if (needsPIIKey && !(process.env.PII_ENCRYPTION_KEY ?? "").trim()) {
    issues.push(
      "PII_ENCRYPTION_KEY is required: recipient details and linked Hackatime/Lapse tokens are encrypted with it. Generate one with `openssl rand -base64 32`.",
    );
  }

  // Transports. A non-loopback database or Redis host is by definition off the
  // developer's machine, so credentials and PII cross a network that has to be
  // encrypted. Loopback is exempt so local dev and CI need no certificates.
  const databaseUrl = (process.env.DATABASE_URL ?? "").trim();
  if (
    databaseUrl &&
    !isLoopbackUrl(databaseUrl) &&
    !/sslmode=(require|verify-ca|verify-full|prefer)/i.test(databaseUrl)
  ) {
    issues.push(
      "DATABASE_URL points at a non-loopback host without sslmode=require; the password and recipient PII would cross the network in cleartext.",
    );
  }
  const redisUrl = (process.env.REDIS_URL ?? "").trim();
  if (isProduction && !redisUrl) {
    issues.push(
      "REDIS_URL is required in production. Without it the app falls back to an unauthenticated local Redis and every rate limit degrades.",
    );
  } else if (redisUrl && !isLoopbackUrl(redisUrl) && !redisUrl.startsWith("rediss://")) {
    issues.push(
      "REDIS_URL points at a non-loopback host without rediss://; REDIS_PASSWORD would cross the network in cleartext.",
    );
  }

  // trustHost derives the origin from Host: require https in production.
  if (isProduction) {
    const authUrl = (process.env.AUTH_URL ?? "").trim();
    let isHttps = false;
    try {
      isHttps = new URL(authUrl).protocol === "https:";
    } catch {
      isHttps = false;
    }
    if (!isHttps) {
      issues.push("AUTH_URL must be an absolute https:// URL in production (trustHost is enabled).");
    }

    // Off => clientIpFrom returns a constant, so every per-IP limit collapses
    // into one shared Redis key. Production is fronted by Caddy.
    const trustProxy = (process.env.TRUST_PROXY ?? "").trim().toLowerCase();
    if (trustProxy !== "true" && trustProxy !== "1") {
      issues.push(
        'TRUST_PROXY must be "true" in production, otherwise every client shares one rate-limit bucket and a single attacker can lock out all users.',
      );
    }
  }

  return { ok: issues.length === 0, issues };
}

let validated = false;

export function assertEnv(): void {
  if (validated) return;
  validated = true;
  const { ok, issues } = validateEnv();
  if (ok) return;
  const message = `Invalid environment:\n- ${issues.join("\n- ")}`;
  if (process.env.NODE_ENV === "production") {
    throw new Error(message);
  }
  console.warn(`[env] ${message}`);
}