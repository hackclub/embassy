"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { HACKCLUB_PROVIDER_ID } from "@/lib/auth-url";
import { safeNext } from "@/lib/safe-next";

/**
 * Direct-to-HCA sign-in page.
 *
 * Auth.js renders its built-in chooser at `/api/auth/signin` when we redirect
 * there without a provider id (one more click on "Sign in with Hack Club").
 * A GET to `/api/auth/signin/hackclub` is NOT a shortcut — Auth.js only starts
 * the flow on POST + csrfToken there (see docs/TOOLING.md), so a plain link
 * 500s with `UnknownAction`.
 *
 * This page replaces that chooser: on mount it calls
 * `signIn("hackclub")` which POSTs correctly and lands straight on
 * auth.hackclub.com. `pages.signIn` in auth.ts points here, so every
 * unauthenticated redirect and every popup-blocked fallback skips the click.
 */
function DirectSignInInner() {
  const searchParams = useSearchParams();
  const raw = searchParams.get("callbackUrl") ?? "/me";
  // /welcome is a legitimate first landing right after auth (the discovery
  // question), so opt into it here. Auth helpers and off-origin values still
  // fall back to /me via safeNext itself — no raw checks in this file.
  const callbackUrl = safeNext(raw, "/me", { allowWelcome: true });
  const rawEmail = (searchParams.get("email") ?? "").trim();
  const emailHint = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawEmail)
    ? rawEmail
    : undefined;

  useEffect(() => {
    // login_hint is only a hint: HCA may prefill the email, or ignore it and
    // show its normal chooser. Either way the user lands on HCA to continue.
    void signIn(
      HACKCLUB_PROVIDER_ID,
      { callbackUrl },
      emailHint ? { login_hint: emailHint } : undefined,
    );
  }, [callbackUrl, emailHint]);

  return (
    <div className="grid min-h-svh place-items-center bg-muted/40 p-6">
      <div className="text-center">
        <p className="text-lg font-semibold">Taking you to Hack Club…</p>
        <p className="mt-1 text-sm text-muted-foreground">
          You should land on Hack Club Auth in a moment.
        </p>
      </div>
    </div>
  );
}

export default function DirectSignInPage() {
  return (
    <Suspense>
      <DirectSignInInner />
    </Suspense>
  );
}
