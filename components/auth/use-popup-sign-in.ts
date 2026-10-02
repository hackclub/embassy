"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { getSession, signIn } from "next-auth/react";
import {
  HACKCLUB_PROVIDER_ID,
  popupCloseUrl,
  signInPageUrl,
} from "@/lib/auth-url";

function isAuthComplete(data: unknown): data is { next?: string } {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: string }).type === "embassy:auth-complete"
  );
}

/**
 * Shared popup-login flow. Opens the login popup (synchronously in the click
 * handler so blockers allow it), resolves the real OAuth URL with a POST via
 * next-auth's signIn() — a plain GET link to /api/auth/signin/hackclub throws
 * UnknownAction in Auth.js v5 — and navigates the popup there. The popup
 * lands on /auth/popup-close, which notifies the opener and closes itself.
 */
export function usePopupSignIn() {
  const router = useRouter();
  const popupRef = useRef<Window | null>(null);
  const callbackRef = useRef("/me");

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (!isAuthComplete(event.data)) return;
      const next =
        typeof event.data.next === "string" && event.data.next.startsWith("/")
          ? event.data.next
          : callbackRef.current;
      try {
        popupRef.current?.close();
      } catch {
        // ignore close errors
      }
      popupRef.current = null;
      router.refresh();
      router.push(next);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router]);

  // If the popup closes without posting a message, refresh anyway — a
  // successful login still issued a session cookie.
  useEffect(() => {
    const id = window.setInterval(() => {
      const popup = popupRef.current;
      if (popup && popup.closed) {
        popupRef.current = null;
        router.refresh();
      }
    }, 800);
    return () => window.clearInterval(id);
  }, [router]);

  const start = useCallback(
    async (callbackUrl: string) => {
      callbackRef.current = callbackUrl;
      // Already signed in? Skip OAuth entirely and go straight there. (This
      // is what keeps "Start now" from logging a signed-in maker out and
      // back in on every click.)
      try {
        const session = await getSession();
        if (session?.user) {
          router.push(callbackUrl);
          return;
        }
      } catch {
        // Session check failed: fall through to the popup flow.
      }
      const popup = window.open(
        "about:blank",
        "embassy-signin",
        "width=520,height=700,menubar=no,toolbar=no,location=yes,status=no",
      );
      if (!popup) {
        // Popup blocked: full-page flow instead.
        await signIn(HACKCLUB_PROVIDER_ID, { callbackUrl });
        return;
      }
      popupRef.current = popup;
      try {
        const res = await signIn(HACKCLUB_PROVIDER_ID, {
          redirect: false,
          callbackUrl: popupCloseUrl(callbackUrl),
        });
        if (res?.url) {
          popup.location.href = res.url;
        } else {
          popup.close();
          popupRef.current = null;
          // POST failed: fall back to the generic sign-in page (full-page
          // GET, whose button POSTs correctly).
          window.location.href = signInPageUrl(callbackUrl);
        }
      } catch {
        try {
          popup.close();
        } catch {
          // ignore
        }
        popupRef.current = null;
        window.location.href = signInPageUrl(callbackUrl);
      }
    },
    [router],
  );

  return start;
}
