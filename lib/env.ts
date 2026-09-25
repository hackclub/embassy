import { z } from "zod";
import { imagePublicBase } from "./r2-public-url";

const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().url(),

  // NextAuth
  AUTH_SECRET: z.string().min(32),
  AUTH_URL: z.string().url(),
  AUTH_HCA_CLIENT_ID: z.string().min(1),
  AUTH_HCA_CLIENT_SECRET: z.string().min(1),

  // Superadmin bootstrap
  SUPERADMIN_EMAILS: z.string().default(""),

  // Redis
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),

  // AES-GCM key, base64, 16/24/32 bytes
  PII_ENCRYPTION_KEY: z
    .string()
    .default("")
    .superRefine((value, ctx) => {
      if (value === "") return;
      let bytes = 0;
      try {
        bytes = Buffer.from(value, "base64").length;
      } catch {
        bytes = 0;
      }
      if (![16, 24, 32].includes(bytes)) {
        ctx.addIssue({
          code: "custom",
          message: `PII_ENCRYPTION_KEY must decode to 16, 24, or 32 bytes (got ${bytes}).`,
        });
      }
    }),

  // Hackatime OAuth
  AUTH_HACKATIME_CLIENT_ID: z.string().min(1).optional(),
  AUTH_HACKATIME_CLIENT_SECRET: z.string().min(1).optional(),

  // Lapse OAuth (Authorization Code + PKCE, Embassy as third-party client)
  AUTH_LAPSE_CLIENT_ID: z.string().min(1).optional(),
  AUTH_LAPSE_CLIENT_SECRET: z.string().min(1).optional(),

  // Email
  EMAIL_PROVIDER: z.enum(["mailpit", "loops"]).default("mailpit"),
  MAILPIT_URL: z.string().url().default("http://127.0.0.1:8025"),
  EMAIL_FROM: z.string().email().optional(),
  LOOPS_API_KEY: z.string().optional(),
  LOOPS_TX_RECIPIENT_FORM_ID: z.string().optional(),

  // Sentry
  SENTRY_DSN: z.string().optional(),
  SENTRY_ORG: z.string().optional(),
  SENTRY_PROJECT: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),

  // Airtable mirror
  AIRTABLE_API_KEY: z.string().optional(),
  AIRTABLE_BASE_ID: z.string().optional(),

  // Feature flags
  FEATURE_EMAIL: z.string().default("false"),
  FEATURE_AIRTABLE: z.string().default("false"),
  FEATURE_RECIPIENT: z.string().default("true"),
  FEATURE_ARI: z.string().default("false"),

  // Ari review platform (https://github.com/hackclub/ari.js)
  ARI_PROGRAM_ID: z.string().optional(),
  ARI_SIGNING_SECRET: z.string().optional(),
  ARI_WEBHOOK_SECRET: z.string().optional(),

  // Cloudflare R2 (S3-compatible image uploads)
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  // Optional: the public base is derived from AUTH_URL when this is absent.
  // A blank value is the natural way to write "unset", and imagePublicBase()
  // treats it that way — so the schema must too, or leaving it blank fails boot.
  R2_PUBLIC_URL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().url().optional(),
  ),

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
    issues.push("ADMIN_BYPASS is set but NODE_ENV=production — the auth bypass must never be enabled in production.");
  }

  const flagOn = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "true";

  const isLoopbackUrl = (raw: string): boolean => {
    try {
      const { hostname } = new URL(raw);
      return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "0.0.0.0";
    } catch {
      return false;
    }
  };
  if (flagOn(process.env.FEATURE_AIRTABLE) && !(process.env.AIRTABLE_API_KEY && process.env.AIRTABLE_BASE_ID)) {
    issues.push("FEATURE_AIRTABLE=true but AIRTABLE_API_KEY/AIRTABLE_BASE_ID are missing.");
  }
  if (flagOn(process.env.FEATURE_EMAIL) && !(process.env.LOOPS_API_KEY || process.env.MAILPIT_URL)) {
    issues.push("FEATURE_EMAIL=true but no email provider is configured (LOOPS_API_KEY or MAILPIT_URL).");
  }
  if (flagOn(process.env.FEATURE_ARI)) {
    for (const key of ["ARI_PROGRAM_ID", "ARI_SIGNING_SECRET", "ARI_WEBHOOK_SECRET"] as const) {
      if (!process.env[key]) issues.push(`FEATURE_ARI=true but ${key} is missing.`);
    }
    // R2_PUBLIC_URL is optional: the public base is derived from AUTH_URL when
    // unset (see lib/r2-public-url.ts), so only the credentials are required.
    for (const key of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const) {
      if (!process.env[key]) issues.push(`FEATURE_ARI=true but ${key} is missing (R2 hosts thumbnails).`);
    }
    // Ari fetches thumbnail_url from its own infrastructure during review, so
    // a loopback host here means every reviewed ship shows a broken image —
    // and nothing in the app can tell the maker.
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

  // #14: with trustHost:true, Auth.js derives the redirect origin from the
  // request Host. In production the configured origin must be https so a
  // spoofed Host / direct exposure can't drive an insecure signin redirect.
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