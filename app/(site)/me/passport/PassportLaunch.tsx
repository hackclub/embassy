"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./passportStrip.module.css";

const passportsUrl = "https://passports.hackclub.com";
const pageCount = 10;
const unfoldStart = 250;
const unfoldStep = 160;
const unfoldDuration = 760;
const unfoldTotal = unfoldStart + (pageCount - 2) * unfoldStep + unfoldDuration;
const holdAfterUnfold = 450;
const pageImage = { src: "/passportDataPage.webp", width: 1416, height: 996 };
const pageSizes = "(min-width: 1024px) 400px, 70vw";

type Phase = "idle" | "unfolding";

const finishTiming = { "--finishDelay": `${unfoldTotal - 350}ms` } as React.CSSProperties;

function addResourceHint(rel: "preconnect" | "prefetch") {
  if (document.head.querySelector(`link[rel="${rel}"][href="${passportsUrl}"]`)) return;
  const hint = document.createElement("link");
  hint.rel = rel;
  hint.href = passportsUrl;
  document.head.append(hint);
}

function StripPage({ index }: { index: number }) {
  if (index >= pageCount) return null;
  const isFirst = index === 0;
  // alternate the fold direction so the stack starts out as a concertina
  const foldFrom = index % 2 ? "178deg" : "-178deg";
  const shadeDirection = index % 2 ? "to left" : "to right";

  return (
    <div
      className={`${styles.page} ${isFirst ? styles.firstPage : styles.foldedPage}`}
      style={
        {
          "--foldFrom": foldFrom,
          "--unfoldDelay": `${unfoldStart + (index - 1) * unfoldStep}ms`,
        } as React.CSSProperties
      }
    >
      <div className={styles.face}>
        <Image {...pageImage} alt="" sizes={pageSizes} className="h-full w-full object-cover" />
        {!isFirst && (
          <div
            className={styles.shade}
            style={{
              background: `linear-gradient(${shadeDirection}, rgba(30, 15, 70, 0.45), rgba(255, 255, 255, 0.15))`,
            }}
          />
        )}
      </div>
      <div className={styles.back} />
      <StripPage index={index + 1} />
    </div>
  );
}

export default function PassportLaunch({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [warm, setWarm] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const pendingTimers = timers.current;
    // the back button can restore this page from bfcache with the strip still up
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setPhase("idle");
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      pendingTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  const leave = () => window.location.assign(passportsUrl);

  const warmUp = () => {
    addResourceHint("preconnect");
    setWarm(true);
  };

  const onClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    event.preventDefault();
    if (phase !== "idle") return;
    addResourceHint("prefetch");
    setPhase("unfolding");
    timers.current.push(window.setTimeout(leave, unfoldTotal + holdAfterUnfold));
  };

  return (
    <>
      <a
        href={passportsUrl}
        className={className}
        onClick={onClick}
        onPointerEnter={warmUp}
        onFocus={warmUp}
      >
        {children}
      </a>
      {/* warms the image cache so the strip doesn't pop in blank */}
      {warm && (
        <Image {...pageImage} alt="" sizes={pageSizes} loading="eager" className="hidden" />
      )}

      {phase !== "idle" &&
        createPortal(
          <div
            role="status"
            onClick={leave}
            className="fixed inset-0 z-[1000] cursor-pointer overflow-hidden"
          >
            <span className="sr-only">opening passports.hackclub.com</span>
            <div
              aria-hidden="true"
              className={styles.stage}
            >
              <div className={styles.strip}>
                <div className={styles.finishShadow} style={finishTiming} />
                <StripPage index={0} />
                <div className={styles.finish} style={finishTiming} />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
