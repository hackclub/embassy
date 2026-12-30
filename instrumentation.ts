import type { Instrumentation } from "next";
import { assertEnv } from "@/lib/env";

export async function register() {
  assertEnv();
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    const { initSentry } = await import("@/lib/sentry");
    initSentry();
  }
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // the list takes about ten seconds to load, so the first visitor should not wait for it
    const { slackCustomEmoji } = await import("@/lib/slack-emoji");
    void slackCustomEmoji();
    if (process.env.SIGNUPS_TABLE_ID) {
      const { startSignupSync } = await import("@/lib/signupSync");
      startSignupSync();
    }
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
