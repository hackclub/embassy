import { assertEnv } from "@/lib/env";

export async function register() {
  assertEnv();
  // Enable Sentry tracing on both server runtimes. `proxy.ts` runs on the
  // edge runtime, so gating on nodejs-only left middleware/proxy spans
  // uninstrumented and broke distributed traces at the edge boundary.
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    const { initSentry } = await import("@/lib/sentry");
    initSentry();
  }
}
