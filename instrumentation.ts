import type { Instrumentation } from "next";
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

/**
 * Server actions and route handlers that throw are caught by Next, not by us, so
 * nothing reached Sentry from them: a failed action returned its message to the
 * client and vanished. Next calls this hook with whatever it caught, which is the
 * only place those errors can be re-reported.
 *
 * Validation results are not thrown. A form action that rejects bad input
 * returns `{ error }` as its state on purpose, and that path is reported to the
 * user rather than here.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  const { captureRequestError } = await import("@sentry/nextjs");
  captureRequestError(error, request, {
    ...context,
    routerKind: context.routerKind,
  });
};
