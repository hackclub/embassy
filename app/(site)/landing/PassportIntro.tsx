"use client";

import Image from "next/image";

export default function PassportIntro() {
  return (
    <>
      <style>{`
        .passport-intro {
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
        .embassy-corner-logo {
          position: fixed;
          z-index: 40;
          top: 12px;
          left: 16px;
          width: 180px;
          height: auto;
          image-rendering: pixelated;
          opacity: 0;
          pointer-events: none;
          animation: logo-in 0.4s ease 1.52s forwards;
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
        @keyframes logo-in {
          from {
            opacity: 0;
            transform: translateY(-4px);
          }
          to {
            opacity: 1;
            transform: none;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .passport-intro {
            animation: none;
            display: none;
          }
          .embassy-corner-logo {
            animation: none;
            opacity: 1;
          }
        }
      `}</style>
      <Image
        src="/embassy-passport.png"
        alt=""
        aria-hidden="true"
        width={600}
        height={600}
        priority
        className="passport-intro"
      />
      <Image
        src="/embassy-logo.png"
        alt="Embassy"
        width={360}
        height={120}
        priority
        className="embassy-corner-logo"
      />
    </>
  );
}
