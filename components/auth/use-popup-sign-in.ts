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

async function postToProvider(popup: Window, callbackUrl: string): Promise<boolean> {
  const csrfRes = await fetch("/api/auth/csrf", { credentials: "same-origin" });
  if (!csrfRes.ok) return false;
  const body = (await csrfRes.json()) as { csrfToken?: unknown };
  const csrfToken = typeof body.csrfToken === "string" ? body.csrfToken : null;
  if (!csrfToken) return false;

  const doc = popup.document;
  const form = doc.createElement("form");
  form.method = "POST";
  form.action = `/api/auth/signin/${HACKCLUB_PROVIDER_ID}`;
  const fields: Array<[string, string]> = [
    ["csrfToken", csrfToken],
    ["callbackUrl", callbackUrl],
  ];
  for (const [name, value] of fields) {
    const input = doc.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  doc.body.appendChild(form);
  form.submit();
  return true;
}

export function usePopupSignIn() {
  const router = useRouter();
  const popupRef = useRef<Window | null>(null);
  const sourceRef = useRef<Window | null>(null);
  const callbackRef = useRef("/me");

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== sourceRef.current) return;
      if (!isAuthComplete(event.data)) return;
      const next = safeNext(
        typeof event.data.next === "string" ? event.data.next : null,
        callbackRef.current,
      );
      try {
        popupRef.current?.close();
      } catch {}
      popupRef.current = null;
      sourceRef.current = null;
      router.refresh();
      router.push(next);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router]);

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
      try {
        const session = await getSession();
        if (session?.user) {
          router.push(callbackUrl);
          return;
        }
      } catch {}
      const popup = window.open(
        "about:blank",
        "embassy-signin",
        "width=520,height=700,menubar=no,toolbar=no,location=yes,status=no",
      );
      if (!popup) {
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
        if (res?.url && /^https:\/\/auth\.hackclub\.com\//.test(res.url)) {
          popup.location.href = res.url;
        } else {
          const submitted = await postToProvider(popup, popupCloseUrl(callbackUrl));
          if (!submitted) {
            popup.close();
            popupRef.current = null;
            sourceRef.current = null;
            window.location.href = signInPageUrl(callbackUrl);
          }
        }
      } catch {
        try {
          popup.close();
        } catch {}
        popupRef.current = null;
        sourceRef.current = null;
        window.location.href = signInPageUrl(callbackUrl);
      }
    },
    [router],
  );

  return start;
}
