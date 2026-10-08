// This file configures the initialization of Sentry for edge features (middleware, edge routes, and so on).
// Delegates to lib/sentry.ts so there is exactly one Sentry.init() config
// (shared with instrumentation.ts register()). Keeps the PII redaction
// hooks and env-based tracesSampleRate instead of the wizard defaults.
// Note that this config is unrelated to the Vercel Edge Runtime and is also required when running locally.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import { initSentry } from "./lib/sentry";

initSentry();
