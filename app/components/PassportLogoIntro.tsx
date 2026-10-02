"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * The page-load logo intro: the passport mark blooms in the centre of the
 * screen, shrinks into the top-left corner, and hands off to the header's
 * wordmark. Mounted in the site layout, so it plays on every page.
 *
 * The handoff is expressed in CSS (`:has(.logo-intro-passport)`) rather than by
 * setting an attribute on <html>: `:has()` matches from the first paint, where
 * an attribute set from an effect would land after hydration and let the wordmark
 * flash in early. Mutating <html> from an inline script fixes that but is a
 * hydration mismatch React will not patch over.
 */
export default function PassportLogoIntro() {
  // Flipped by the animation's own end, not a timer: the wordmark must not appear
  // until the mark has left the corner, and the two must never share the screen.
  const [done, setDone] = useState(false);
  const pathname = usePathname() ?? "";

  // The animation's last keyframes park the mark in the header's top-left corner.
  // `/` renders no header, so skip the intro there and let the hero paint.
  const isLanding = pathname === "/";

  useEffect(() => {
    if (done || isLanding) return;
    // Safety net: if animationend never arrives (a throttled background tab) the
    // header logo must still come back.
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
          onAnimationEnd={() => setDone(true)}
        />
      )}
    </>
  );
}
