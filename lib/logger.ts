import pino from "pino";

const isDevelopment = process.env.NODE_ENV !== "production";

const REDACT_PATHS = [
  "email", "*.email", "recipientEmail", "*.recipientEmail", "userEmail", "*.userEmail",
  "password", "*.password", "token", "*.token",
  "access_token", "*.access_token", "refresh_token", "*.refresh_token", "id_token", "*.id_token",
  "apiKey", "*.apiKey", "secret", "*.secret",
  "authorization", "*.authorization", "cookie", "*.cookie",
  "req.headers.authorization", "req.headers.cookie",
  "headers.authorization", "headers.cookie",
  "addressLine1", "*.addressLine1", "addressLine2", "*.addressLine2",
  "addressCity", "*.addressCity", "addressState", "*.addressState",
  "addressPostal", "*.addressPostal", "addressCountry", "*.addressCountry",
  "birthdate", "*.birthdate", "dateOfBirth", "*.dateOfBirth",
  "emergencyContact", "*.emergencyContact", "photoUrl", "*.photoUrl",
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