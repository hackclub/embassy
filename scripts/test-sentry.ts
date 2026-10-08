/**
 * Manual Sentry smoke test (server-side).
 *
 * Run with:
 *   SENTRY_DSN="<your-dsn>" bun scripts/test-sentry.ts
 *   # or bun --env-file=.env scripts/test-sentry.ts (bun loads .env automatically)
 *
 * It initialises the same server config the app uses (lib/sentry.ts) and
 * sends a captured exception + a trace so you can confirm both
 * Issues and Traces light up in Sentry without touching prod traffic.
 */
import * as Sentry from "@sentry/nextjs";
import { initSentry } from "../lib/sentry";

initSentry();

// Never let the throwaway smoke test fail `next build` / `bunx tsc --noEmit`
// — it is a manual script, not app code. Build-time type collection must not
// treat its top-level control flow as unreachable or process.exit as fatal.
async function main(): Promise<void> {
  console.log("[sentry-test] Sentry initialised, sending test error + trace...");

  await Sentry.startSpan({ name: "sentry-test-smoke", op: "test" }, async () => {
    try {
      throw new Error("Sentry smoke test: manual verification (safe to resolve/delete)");
    } catch (error) {
      const eventId = Sentry.captureException(error, {
        tags: { smokeTest: "true", source: "scripts/test-sentry.ts" },
      });
      console.log(`[sentry-test] Captured exception, eventId=${eventId}`);
    }
  });

  const flushed = await Sentry.flush(5000);
  console.log(flushed ? "[sentry-test] Flushed ✓ — check Sentry → Issues → search 'smoke test'" : "[sentry-test] Flush timed out ✗ — check network/DSN");
  process.exit(flushed ? 0 : 1);
}

// `void` instead of top-level `await main()` — tsconfig targets ES2017, so
// top-level await would fail `next build` / `bunx tsc --noEmit` typecheck.
void main();
