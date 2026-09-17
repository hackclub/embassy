import * as Sentry from "@sentry/nextjs";
import { hasAnalyticsConsent } from "./lib/analytics-consent";
import { redactTelemetry } from "./lib/sentry-redaction";

// Browser tracing only runs after the visitor accepts the analytics cookie
// banner. Without consent, Sentry stays initialized-but-disabled (enabled:false)
// so nothing is collected or sent. (security.md #16)
const consented = hasAnalyticsConsent();

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV || "development",
  enabled: consented,
  tracesSampleRate: consented ? 0.1 : 0,
  sendDefaultPii: false,
  beforeSend: redactTelemetry,
  beforeSendTransaction: redactTelemetry,
  beforeSendSpan: redactTelemetry,
  beforeBreadcrumb: redactTelemetry,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
