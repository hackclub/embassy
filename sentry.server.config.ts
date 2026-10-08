// This file configures the initialization of Sentry on the server.
// Delegates to lib/sentry.ts so there is exactly one Sentry.init() config
// (shared with instrumentation.ts register()). Keeps the PII redaction
// hooks and env-based tracesSampleRate instead of the wizard defaults.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import { initSentry } from "./lib/sentry";

initSentry();
