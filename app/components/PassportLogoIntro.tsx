"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { isGuidesPath } from "./chromelessPaths";

const SEEN_KEY = "embassy:logo-intro-seen";

export default function PassportLogoIntro() {
  const [mounted, setMounted] = useState(false);
  const [done, setDone] = useState(false);
  const pathname = usePathname() ?? "";

  // it flies into the header logo, which these pages do not have
  const isHeaderless = pathname === "/" || isGuidesPath(pathname);

  const finish = useCallback(() => {
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
    }
    setDone(true);
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      try {
        if (sessionStorage.getItem(SEEN_KEY) === "1") setDone(true);
      } catch {
      }
      setMounted(true);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    if (!mounted || done || isHeaderless) return;
    const t = setTimeout(finish, 2600);
    return () => clearTimeout(t);
  }, [mounted, done, isHeaderless, finish]);

  if (isHeaderless || !mounted) return null;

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
          unoptimized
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
