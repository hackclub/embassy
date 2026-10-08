import * as Sentry from "@sentry/nextjs";
import { redactTelemetry } from "./sentry-redaction";

const SENTRY_DSN = process.env.SENTRY_DSN;
const ENVIRONMENT = process.env.NODE_ENV || "development";

let initialized = false;

export function initSentry() {
  // `Sentry.init()` is reachable from two paths: `instrumentation.ts`
  // `register()` (Next.js native hook) and the SDK's own
  // `sentry.server.config.ts` / `sentry.edge.config.ts` auto-loading.
  // Guard so the second call doesn't overwrite the first config.
  if (initialized) return;
  initialized = true;

  if (!SENTRY_DSN) {
    console.warn("[Sentry] SENTRY_DSN not set, skipping Sentry initialization");
    return;
  }

  Sentry.init({
    dsn: SENTRY_DSN,
    environment: ENVIRONMENT,
    tracesSampleRate: ENVIRONMENT === "production" ? 0.1 : 1.0,
    debug: false,
    // v11 renamed `sendDefaultPii` to `dataCollection` and removed the old
    // key from the options type — keep only the v11 form since the SDK is
    // pinned to ^11 (redacted-by-default posture unchanged).
    dataCollection: { userInfo: false },
    beforeSend: redactTelemetry,
    beforeBreadcrumb: redactTelemetry,
    beforeSendTransaction: redactTelemetry,
    beforeSendSpan: redactTelemetry,
  });
}

export function captureOrderError(
  error: Error,
  context: { orderId: string; userId?: string; actorType?: string }
) {
  Sentry.withScope((scope) => {
    scope.setTag("orderId", context.orderId);
    if (context.userId) scope.setUser({ id: context.userId });
    if (context.actorType) scope.setTag("actorType", context.actorType);
    Sentry.captureException(error);
  });
}

export function captureEmailError(
  error: Error,
  context: { orderId: string; emailType: string; recipientEmail?: string }
) {
  Sentry.withScope((scope) => {
    scope.setTag("orderId", context.orderId);
    scope.setTag("emailType", context.emailType);
    if (context.recipientEmail) scope.setTag("recipientEmail", "[REDACTED]");
    Sentry.captureException(error);
  });
}

export function captureAPIError(
  error: Error,
  context: { endpoint: string; method: string; apiKeyPrefix?: string }
) {
  Sentry.withScope((scope) => {
    scope.setTag("endpoint", context.endpoint);
    scope.setTag("method", context.method);
    if (context.apiKeyPrefix) scope.setTag("apiKeyPrefix", "[REDACTED]");
    Sentry.captureException(error);
  });
}

export function setSentryUserContext(user: { id: string; role?: string }) {
  Sentry.setUser({ id: user.id, role: user.role });
}

export function addSentryBreadcrumb(
  message: string,
  category: string,
  data?: Record<string, unknown>
) {
  Sentry.addBreadcrumb(redactTelemetry({ message, category, data, level: "info" as const }));
}
