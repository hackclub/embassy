import * as Sentry from "@sentry/nextjs";
import { hasAnalyticsConsent } from "./lib/analytics-consent";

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
  beforeSend(event) {
    if (event.request?.headers) {
      delete event.request.headers.cookie;
      delete event.request.headers.authorization;
    }
    return event;
  },
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
