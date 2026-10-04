"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { getSession, signIn } from "next-auth/react";
import {
  HACKCLUB_PROVIDER_ID,
  popupCloseUrl,
  signInPageUrl,
} from "@/lib/auth-url";
import { safeNext } from "@/lib/safe-next";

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
  // The window we opened, kept separately from popupRef because the "popup
  // closed without messaging us" poller below clears popupRef as soon as it
  // sees popup.closed. That poll can land between the popup posting its
  // completion message and the message being dispatched, and clearing the ref
  // there would make the source check below reject a legitimate sender.
  const sourceRef = useRef<Window | null>(null);
  const callbackRef = useRef("/me");

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      // Origin only proves the message came from *a* window we host. Without
      // the source check, any same-origin iframe or tab can post this and steer
      // the opener. The popup is the only legitimate sender.
      if (event.source !== sourceRef.current) return;
      if (!isAuthComplete(event.data)) return;
      // `next` is attacker-controllable via postMessage, so it gets the same
      // origin-parsed treatment as every other redirect target in the app.
      // A bare `startsWith("/")` test is not enough: browsers treat `\` as `/`
      // for special schemes, so "/\evil.com" passes it and navigates off-site.
      const next = safeNext(
        typeof event.data.next === "string" ? event.data.next : null,
        callbackRef.current,
      );
      try {
        popupRef.current?.close();
      } catch {
        // ignore close errors
      }
      popupRef.current = null;
      // One completion per popup: drop the expected sender so the message
      // can't be replayed to drive another navigation.
      sourceRef.current = null;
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
      sourceRef.current = popup;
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
          sourceRef.current = null;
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
        sourceRef.current = null;
        window.location.href = signInPageUrl(callbackUrl);
      }
    },
    [router],
  );

  return start;
}
