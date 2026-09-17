import * as Sentry from "@sentry/nextjs";
import { redactTelemetry } from "./sentry-redaction";

const SENTRY_DSN = process.env.SENTRY_DSN;
const ENVIRONMENT = process.env.NODE_ENV || "development";

export function initSentry() {
  if (!SENTRY_DSN) {
    console.warn("[Sentry] SENTRY_DSN not set, skipping Sentry initialization");
    return;
  }

  Sentry.init({
    dsn: SENTRY_DSN,
    environment: ENVIRONMENT,
    tracesSampleRate: ENVIRONMENT === "production" ? 0.1 : 1.0,
    debug: false,
    sendDefaultPii: false,
    // Scrub the entire envelope, including exceptions, spans, contexts and
    // auto-generated breadcrumbs, not only the top-level request/message.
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

export function setSentryUserContext(user: { id: string; email?: string; role?: string }) {
  Sentry.setUser({ id: user.id, role: user.role });
}

export function addSentryBreadcrumb(
  message: string,
  category: string,
  data?: Record<string, unknown>
) {
  Sentry.addBreadcrumb(redactTelemetry({ message, category, data, level: "info" as const }));
}
