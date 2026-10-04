import pino from "pino";

const isDevelopment = process.env.NODE_ENV !== "production";

/**
 * Paths pino censors before serialisation.
 *
 * Sentry has a scrubber (lib/sentry-redaction.ts) and the audit writer hashes
 * emails (lib/audit.ts), but pino had neither — so one
 * `logger.warn({ userId, email }, ...)` wrote a superadmin's full address to an
 * unrotated stdout stream. Redaction makes the next careless call site harmless.
 */
// A User row stores a minor's legal name, date of birth and home address in
// cleartext, so passing one to the logger is a second exposure path for the same
// data the ciphertext columns exist to protect — redact on the way out too.
const REDACT_PATHS = [
  "email", "*.email", "recipientEmail", "*.recipientEmail", "userEmail", "*.userEmail",
  "password", "*.password", "token", "*.token",
  "access_token", "*.access_token", "refresh_token", "*.refresh_token", "id_token", "*.id_token",
  "apiKey", "*.apiKey", "secret", "*.secret",
  "authorization", "*.authorization", "cookie", "*.cookie",
  "req.headers.authorization", "req.headers.cookie",
  "headers.authorization", "headers.cookie",
  // Address / identity columns on User and PassportRecipient.
  "addressLine1", "*.addressLine1", "addressLine2", "*.addressLine2",
  "addressCity", "*.addressCity", "addressState", "*.addressState",
  "addressPostal", "*.addressPostal", "addressCountry", "*.addressCountry",
  "birthdate", "*.birthdate", "dateOfBirth", "*.dateOfBirth",
  "emergencyContact", "*.emergencyContact", "photoUrl", "*.photoUrl",
  // Recipient magic-link material: the token ciphertext, its hash and the
  // encrypted third-party credentials hanging off the same rows.
  "recipientName", "*.recipientName", "recipientToken", "*.recipientToken",
  "recipientTokenHash", "*.recipientTokenHash",
  "hackatimeTokenEncrypted", "*.hackatimeTokenEncrypted",
  "lapseTokenEncrypted", "*.lapseTokenEncrypted",
  "firstName", "*.firstName", "lastName", "*.lastName",
];

const logger = pino({
  redact: { paths: REDACT_PATHS, censor: "[REDACTED]", remove: false },
  level: process.env.LOG_LEVEL || (isDevelopment ? "debug" : "info"),
  transport: isDevelopment
    ? {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "HH:MM:ss Z",
          ignore: "pid,hostname",
        },
      }
    : undefined,
  formatters: {
    level: (label) => {
      return { level: label };
    },
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  base: {
    service: "embassy",
    environment: process.env.NODE_ENV || "development",
  },
});

export function createLogger(context: Record<string, unknown> = {}) {
  return logger.child(context);
}

export default logger;