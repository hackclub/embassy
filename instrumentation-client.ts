import * as Sentry from "@sentry/nextjs";
import { hasAnalyticsConsent } from "./lib/analytics-consent";
import { redactTelemetry } from "./lib/sentry-redaction";

const consented = hasAnalyticsConsent();

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV || "development",
  enabled: consented,
  tracesSampleRate: consented ? 0.1 : 0,
  // v11 option shape; matches lib/sentry.ts server config.
  dataCollection: { userInfo: false },
  beforeSend: redactTelemetry,
  beforeSendTransaction: redactTelemetry,
  beforeSendSpan: redactTelemetry,
  beforeBreadcrumb: redactTelemetry,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
