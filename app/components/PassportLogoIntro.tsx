"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const SEEN_KEY = "embassy:logo-intro-seen";

export default function PassportLogoIntro() {
  // `mounted` gates the image on the client: the server (and the first
  // client render) output nothing, so there is no hydration mismatch, and a
  // refresh with the seen-flag set never puts the image in the DOM at all —
  // no flash of a restarting animation.
  const [mounted, setMounted] = useState(false);
  const [done, setDone] = useState(false);
  const pathname = usePathname() ?? "";

  const isLanding = pathname === "/";

  const finish = useCallback(() => {
    // Remember for the tab session, so a refresh (or a dev Fast Refresh
    // reload, which remounts this component from scratch and would otherwise
    // replay the whole flight) never plays the intro twice.
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      // Storage unavailable (private mode): replay is harmless, just play.
    }
    setDone(true);
  }, []);

  useEffect(() => {
    // Deferred to a frame callback (never synchronous setState in the body):
    // the server and the first client render both output nothing, so a
    // refresh with the seen-flag set never puts the image in the DOM at all.
    const id = requestAnimationFrame(() => {
      try {
        if (sessionStorage.getItem(SEEN_KEY) === "1") setDone(true);
      } catch {
        // Storage unavailable: fall through and play once.
      }
      setMounted(true);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    if (!mounted || done || isLanding) return;
    const t = setTimeout(finish, 2600);
    return () => clearTimeout(t);
  }, [mounted, done, isLanding, finish]);

  if (isLanding || !mounted) return null;

  if (isLanding) return null;

  return (
    <>
      <style>{`
        .logo-intro-passport {
          --pp-center: min(64vw, 300px);
          position: fixed;
          z-index: 40;
          top: 50%;
          left: 50%;
          width: var(--pp-center);
          height: auto;
          opacity: 0;
          transform: translate(-50%, -50%) scale(0.85);
          image-rendering: pixelated;
          pointer-events: none;
          animation: pp-in 1.9s cubic-bezier(0.2, 0, 0, 1) forwards;
        }
        @keyframes pp-in {
          0% {
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%) scale(0.85);
            opacity: 0;
            width: var(--pp-center);
          }
          25% {
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%) scale(1);
            opacity: 1;
            width: var(--pp-center);
          }
          55% {
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%) scale(1);
            opacity: 1;
            width: var(--pp-center);
          }
          80% {
            top: 12px;
            left: 16px;
            transform: none;
            opacity: 1;
            width: 56px;
          }
          100% {
            top: 12px;
            left: 16px;
            transform: none;
            opacity: 0;
            visibility: hidden;
            width: 56px;
          }
        }
        .header-glider {
          transition: opacity 0.4s ease;
        }
        /* Hold the wordmark back for exactly as long as the mark is on screen. */
        body:has(.logo-intro-passport) .header-glider {
          opacity: 0;
        }
        @media (prefers-reduced-motion: reduce) {
          .logo-intro-passport {
            animation: none;
            display: none;
          }
          /* :has() matches a display:none element, so the wordmark would stay
             hidden forever without this. */
          body:has(.logo-intro-passport) .header-glider {
            opacity: 1;
          }
        }
      `}</style>
      {!done && (
        <Image
          src="/embassy-passport.png"
          alt=""
          aria-hidden="true"
          width={550}
          height={590}
          priority
          className="logo-intro-passport"
          onAnimationEnd={finish}
        />
      )}
    </>
  );
}
