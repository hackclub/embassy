import type { Instrumentation } from "next";
import { assertEnv } from "@/lib/env";

export async function register() {
  assertEnv();
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    const { initSentry } = await import("@/lib/sentry");
    initSentry();
  }
}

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
