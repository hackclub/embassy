import * as Sentry from "@sentry/nextjs";
import { initSentry } from "../lib/sentry";

initSentry();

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

