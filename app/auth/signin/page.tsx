"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { HACKCLUB_PROVIDER_ID } from "@/lib/auth-url";
import { safeNext } from "@/lib/safe-next";

function DirectSignInInner() {
  const searchParams = useSearchParams();
  const raw = searchParams.get("callbackUrl") ?? "/me";
  const failed = searchParams.has("error");
  const rawEmail = (searchParams.get("email") ?? "").trim();
  const emailHint = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawEmail)
    ? rawEmail
    : undefined;

  useEffect(() => {
    // retrying a cancelled or failed login by itself loops
    if (failed) {
      if (window.opener) window.close();
      window.location.replace("/");
      return;
    }
    const callbackUrl = safeNext(raw, "/me", {
      allowWelcome: true,
      origin: window.location.origin,
    });
    void signIn(
      HACKCLUB_PROVIDER_ID,
      { callbackUrl },
      emailHint ? { login_hint: emailHint } : undefined,
    );
  }, [raw, failed, emailHint]);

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
