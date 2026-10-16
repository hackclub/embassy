import * as Sentry from "@sentry/nextjs";
import { redactTelemetry } from "./sentry-redaction";

const SENTRY_DSN = process.env.SENTRY_DSN;
const ENVIRONMENT = process.env.NODE_ENV || "development";

let initialized = false;

export function initSentry() {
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
    dataCollection: { userInfo: false },
    // SDK v10 defaults to 'stream', which ignores the request-lifecycle span
    // hooks and warns about it on every boot. 'static' restores them so
    // beforeSendSpan and ignoreSpans actually run.
    traceLifecycle: "static",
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

export function captureSubmissionError(
  message: string,
  context: { userId?: string; projectId?: string; code?: string },
  level: "warning" | "error" = "warning",
) {
  Sentry.withScope((scope) => {
    if (context.userId) scope.setUser({ id: context.userId });
    if (context.projectId) scope.setTag("projectId", context.projectId);
    if (context.code) scope.setTag("submitCode", context.code);
    scope.setTag("area", "submission");
    Sentry.captureMessage(message, level);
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
