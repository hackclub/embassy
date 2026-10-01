"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * The page-load logo intro: the passport mark blooms in the centre of the
 * screen, shrinks into the top-left corner, and hands off to the header's
 * wordmark.
 *
 * This used to live on the landing page only, so every other page — all of /me
 * included — loaded with no intro at all. Mounted in the site layout instead, a
 * refresh plays it everywhere.
 *
 * The handoff is expressed in CSS (`:has(.logo-intro-passport)`) rather than by
 * setting an attribute on <html>. Two reasons, both learned the hard way:
 *   - The intro element is server-rendered, so `:has()` matches from the very
 *     first paint. An attribute set from an effect landed only after hydration
 *     and let the wordmark flash in the corner ahead of the animation; setting
 *     it from an inline script fixed the flash but mutated <html> before React
 *     hydrated, which React reports as a hydration mismatch and will not patch.
 *   - React owns <html>. Anything we add there is an attribute it did not render.
 */
export default function PassportLogoIntro() {
  // Flipped by the animation's own end, not a timer: the wordmark must not
  // appear until the mark has actually left the corner, and the two must never
  // be on screen together.
  const [done, setDone] = useState(false);
  const pathname = usePathname() ?? "";

  // The animation's last keyframes park the mark in the header's top-left
  // corner, where the wordmark it hands off to lives. `/` renders no header, so
  // there is nothing to hand off to and the mark would shrink into an empty
  // corner and vanish. Skip the intro there and let the hero paint straight
  // away — it carries its own passport art anyway.
  const isLanding = pathname === "/";

  useEffect(() => {
    if (done || isLanding) return;
    // Safety net: if animationend never arrives (a throttled background tab at
    // the end of the animation, say) the header logo must still come back.
    const t = setTimeout(() => setDone(true), 2600);
    return () => clearTimeout(t);
  }, [done, isLanding]);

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
        /* Hold the wordmark back for exactly as long as the mark is on screen,
           so the corner is never empty-then-double and never double-then-empty. */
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
          onAnimationEnd={() => setDone(true)}
        />
      )}
    </>
  );
}
