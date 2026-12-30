import { z } from "zod";
import { imagePublicBase } from "./r2-public-url";
import { recipientDetailsEnabled } from "./flags";

const PLACEHOLDER_RE =
  /^(generate|placeholder|changeme|change[-_ ]?me|secret|password|passwd|your|example|sample|dummy|todo|fake|replace|insert|xxx+)/i;

const SECRET_MIN_BYTES = 32;

function secretValueBytes(value: string): number {
  const trimmed = value.trim();
  if (/^[0-9a-f]+$/i.test(trimmed) && trimmed.length % 2 === 0) {
    return trimmed.length / 2;
  }
  const decoded = Buffer.from(trimmed, "base64");
  const canonical =
    decoded.toString("base64").replace(/=+$/, "") === trimmed.replace(/=+$/, "");
  return canonical ? decoded.length : Buffer.byteLength(trimmed);
}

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
  DATABASE_URL: z.string().url(),

  AUTH_SECRET: secret("AUTH_SECRET"),
  AUTH_URL: z.string().url(),
  AUTH_HCA_CLIENT_ID: z.string().min(1),
  AUTH_HCA_CLIENT_SECRET: secret("AUTH_HCA_CLIENT_SECRET", 16),
  AUTH_HCA_SCOPES: z.string().optional(),

  SUPERADMIN_EMAILS: z.string().default(""),

  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),

  PII_ENCRYPTION_KEY: aesKeyBase64("PII_ENCRYPTION_KEY", { allowEmpty: true }),

  AUTH_HACKATIME_CLIENT_ID: z.string().min(1).optional(),
  AUTH_HACKATIME_CLIENT_SECRET: secret("AUTH_HACKATIME_CLIENT_SECRET", 16).optional(),

  EMAIL_PROVIDER: z.enum(["mailpit", "loops"]).default("mailpit"),
  MAILPIT_URL: z.string().url().default("http://127.0.0.1:8025"),
  EMAIL_FROM: z.string().email().optional(),
  LOOPS_API_KEY: externalCredential("LOOPS_API_KEY").optional(),
  LOOPS_TX_RECIPIENT_FORM_ID: z.string().optional(),

  SENTRY_DSN: z.string().optional(),
  SENTRY_ORG: z.string().optional(),
  SENTRY_PROJECT: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
  PLAUSIBLE_SCRIPT_URL: z.string().optional(),

  AIRTABLE_API_KEY: externalCredential("AIRTABLE_API_KEY").optional(),
  AIRTABLE_BASE_ID: z.string().optional(),
  AIRTABLE_MIRROR_PII: z.string().optional(),

  FEATURE_EMAIL: z.string().default("false"),
  FEATURE_AIRTABLE: z.string().default("false"),
  FEATURE_RECIPIENT: z.string().default("true"),
  FEATURE_ARI: z.string().default("false"),
  FEATURE_SUBMISSIONS: z.string().default("false"),
  FEATURE_SLACK: z.string().default("false"),
  SLACK_BOT_TOKEN: externalCredential("SLACK_BOT_TOKEN").optional(),
  FEATURE_SLACK_OUTREACH: z.string().default("false"),
  SLACK_SIGNING_SECRET: externalCredential("SLACK_SIGNING_SECRET").optional(),
  SLACK_UPDATES_CHANNEL_ID: z.string().optional(),
  SLACK_OUTREACH_ALLOWED_SLACK_IDS: z.string().optional(),

  ARI_PROGRAM_ID: z.string().optional(),
  ARI_SIGNING_SECRET: externalCredential("ARI_SIGNING_SECRET").optional(),
  ARI_WEBHOOK_SECRET: externalCredential("ARI_WEBHOOK_SECRET").optional(),
  FEATURE_THESIS: z.string().default("false"),
  THESIS_URL: z.string().optional(),
  THESIS_PROGRAM_ID: z.string().optional(),
  THESIS_SIGNING_SECRET: externalCredential("THESIS_SIGNING_SECRET").optional(),
  THESIS_ADMIN_SECRETS: z.string().optional(),
  THESIS_WEBHOOK_SECRET: externalCredential("THESIS_WEBHOOK_SECRET").optional(),
  FEATURE_JOURNAL_REVIEW: z.string().default("false"),

  FEATURE_UNIFIED: z.string().default("false"),
  UNIFIED_AIRTABLE_API_KEY: externalCredential("UNIFIED_AIRTABLE_API_KEY").optional(),
  UNIFIED_AIRTABLE_BASE_ID: z.string().optional(),
  UNIFIED_SUBMISSIONS_TABLE_ID: z.string().optional(),
  SIGNUPS_TABLE_ID: z.string().optional(),

  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: externalCredential("R2_SECRET_ACCESS_KEY").optional(),
  R2_BUCKET: z.string().optional(),
  R2_PUBLIC_URL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().url().optional(),
  ),

  TRUST_PROXY: z.string().optional(),

  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),

  ADMIN_BYPASS: z.string().optional(),
});

export interface EnvValidation {
  ok: boolean;
  issues: string[];
  warnings: string[];
}

export function validateEnv(): EnvValidation {
  const parsed = envSchema.safeParse(process.env);
  const issues: string[] = [];
  const warnings: string[] = [];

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

  const hostnameOf = (raw: string): string => {
    const value = raw.trim();
    if (!value) return "";
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)
      ? value
      : `redis://${value}`;
    try {
      return new URL(withScheme).hostname.toLowerCase();
    } catch {
      return "";
    }
  };

  const isLoopbackUrl = (raw: string): boolean => {
    const hostname = hostnameOf(raw);
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "0.0.0.0"
    );
  };

  const isPrivateHost = (raw: string): boolean => {
    const hostname = hostnameOf(raw);
    if (!hostname) return false;
    if (!hostname.includes(".")) return true;
    return (
      hostname.endsWith(".svc") ||
      hostname.endsWith(".svc.cluster.local") ||
      hostname.endsWith(".cluster.local") ||
      hostname.endsWith(".internal") ||
      hostname.endsWith(".local")
    );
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
  if (
    isProduction &&
    flagOn(process.env.FEATURE_EMAIL) &&
    (process.env.EMAIL_PROVIDER ?? "mailpit").trim().toLowerCase() === "mailpit"
  ) {
    issues.push(
      "FEATURE_EMAIL=true with EMAIL_PROVIDER=mailpit in production: order confirmations would report success while delivering to localhost. Set EMAIL_PROVIDER=loops with LOOPS_API_KEY, or turn email off with FEATURE_EMAIL=false.",
    );
  }
  const superadminEmails = (process.env.SUPERADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const exampleSuperadmins = superadminEmails.filter((e) =>
    e.endsWith("@example.com"),
  );
  if (exampleSuperadmins.length > 0) {
    issues.push(
      `SUPERADMIN_EMAILS holds example address(es) (${exampleSuperadmins.join(", ")}); anyone controlling that address becomes SUPERADMIN. Replace with real owner address(es).`,
    );
  }
  if (flagOn(process.env.FEATURE_THESIS)) {
    for (const key of [
      "THESIS_URL",
      "THESIS_PROGRAM_ID",
      "THESIS_SIGNING_SECRET",
      "THESIS_WEBHOOK_SECRET",
    ] as const) {
      if (!process.env[key]) issues.push(`FEATURE_THESIS=true but ${key} is missing.`);
    }
    if (
      process.env.THESIS_SIGNING_SECRET &&
      process.env.THESIS_SIGNING_SECRET === process.env.THESIS_WEBHOOK_SECRET
    ) {
      issues.push(
        "THESIS_SIGNING_SECRET and THESIS_WEBHOOK_SECRET are the same value. Rotate them to two distinct secrets.",
      );
    }
  }
  if (flagOn(process.env.FEATURE_ARI) || flagOn(process.env.FEATURE_THESIS)) {
    const reviewFlag = flagOn(process.env.FEATURE_THESIS) ? "FEATURE_THESIS" : "FEATURE_ARI";
    for (const key of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const) {
      if (!process.env[key]) issues.push(`${reviewFlag}=true but ${key} is missing (R2 hosts thumbnails).`);
    }
    const publicBase = imagePublicBase();
    if (!publicBase) {
      warnings.push(`${reviewFlag}=true but no public image base: set R2_PUBLIC_URL or AUTH_URL.`);
    } else if (isLoopbackUrl(publicBase)) {
      warnings.push(
        isProduction
          ? "The public image base points at loopback; the review platform cannot fetch thumbnails from it in production."
          : "The public image base points at loopback. Fine for local dev, but the review platform cannot fetch thumbnails from it.",
      );
    }
  }
  if (flagOn(process.env.FEATURE_ARI)) {
    for (const key of ["ARI_PROGRAM_ID", "ARI_SIGNING_SECRET", "ARI_WEBHOOK_SECRET"] as const) {
      if (!process.env[key]) issues.push(`FEATURE_ARI=true but ${key} is missing.`);
    }
    if (
      process.env.ARI_SIGNING_SECRET &&
      process.env.ARI_SIGNING_SECRET === process.env.ARI_WEBHOOK_SECRET
    ) {
      issues.push(
        "ARI_SIGNING_SECRET and ARI_WEBHOOK_SECRET are the same value. Rotate them to two distinct secrets.",
      );
    }
  }
  if (flagOn(process.env.FEATURE_UNIFIED)) {
    for (const key of [
      "UNIFIED_AIRTABLE_API_KEY",
      "UNIFIED_AIRTABLE_BASE_ID",
      "UNIFIED_SUBMISSIONS_TABLE_ID",
    ] as const) {
      if (!process.env[key]) issues.push(`FEATURE_UNIFIED=true but ${key} is missing.`);
    }
  }
  if (flagOn(process.env.FEATURE_SLACK) && !(process.env.SLACK_BOT_TOKEN ?? "").trim()) {
    issues.push("FEATURE_SLACK=true but SLACK_BOT_TOKEN is missing.");
  }
  if (flagOn(process.env.FEATURE_SLACK_OUTREACH)) {
    for (const key of [
      "SLACK_BOT_TOKEN",
      "SLACK_SIGNING_SECRET",
      "SLACK_UPDATES_CHANNEL_ID",
    ] as const) {
      if (!(process.env[key] ?? "").trim()) {
        issues.push(`FEATURE_SLACK_OUTREACH=true but ${key} is missing.`);
      }
    }
    if (!isProduction && !(process.env.SLACK_OUTREACH_ALLOWED_SLACK_IDS ?? "").trim()) {
      warnings.push(
        "FEATURE_SLACK_OUTREACH=true without SLACK_OUTREACH_ALLOWED_SLACK_IDS outside production: no DMs will be sent.",
      );
    }
  }

  const needsPIIKey =
    recipientDetailsEnabled() ||
    Boolean(process.env.AUTH_HACKATIME_CLIENT_ID);
  if (needsPIIKey && !(process.env.PII_ENCRYPTION_KEY ?? "").trim()) {
    issues.push(
      "PII_ENCRYPTION_KEY is required: recipient details and linked Hackatime tokens are encrypted with it. Generate one with `openssl rand -base64 32`.",
    );
  }

  const databaseUrl = (process.env.DATABASE_URL ?? "").trim();
  if (
    databaseUrl &&
    !isLoopbackUrl(databaseUrl) &&
    !isPrivateHost(databaseUrl) &&
    !/sslmode=(require|verify-ca|verify-full|prefer)/i.test(databaseUrl)
  ) {
    issues.push(
      "DATABASE_URL points at a non-loopback host without sslmode=require; the password and recipient PII would cross the network in cleartext.",
    );
  }
  const redisUrl = (process.env.REDIS_URL ?? "").trim();
  if (isProduction && !redisUrl) {
    warnings.push(
      "REDIS_URL is not set in production, so the app falls back to an unauthenticated loopback Redis and every rate limit degrades.",
    );
  } else if (
    redisUrl &&
    !isLoopbackUrl(redisUrl) &&
    !isPrivateHost(redisUrl) &&
    !redisUrl.startsWith("rediss://")
  ) {
    issues.push(
      "REDIS_URL points at a non-loopback host without rediss://; REDIS_PASSWORD would cross the network in cleartext.",
    );
  }

  if (isProduction) {
    const authUrl = (process.env.AUTH_URL ?? "").trim();
    let isHttps = false;
    try {
      isHttps = new URL(authUrl).protocol === "https:";
    } catch {
      isHttps = false;
    }
    if (!isHttps) {
      warnings.push(
        "AUTH_URL is not an absolute https:// URL in production; trustHost is enabled so callback and avatar URLs may be built wrong.",
      );
    }

    const trustProxy = (process.env.TRUST_PROXY ?? "").trim().toLowerCase();
    if (trustProxy !== "true" && trustProxy !== "1") {
      issues.push(
        'TRUST_PROXY must be "true" in production, otherwise every client shares one rate-limit bucket and a single attacker can lock out all users.',
      );
    }
  }

  return { ok: issues.length === 0, issues, warnings };
}

let validated = false;

export function envFailureMessage(issues: string[]): string {
  return `Invalid environment: ${issues.join(" | ")}`;
}

export function assertEnv(): void {
  if (validated) return;
  validated = true;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { ok, issues, warnings } = validateEnv();
  for (const warning of warnings) console.warn(`[env] ${warning}`);
  if (ok) return;
  if (process.env.NODE_ENV === "production") {
    for (const issue of issues) console.error(`[env] ${issue}`);
    throw new Error(envFailureMessage(issues));
  }
  console.warn(`[env] ${envFailureMessage(issues)}`);
}