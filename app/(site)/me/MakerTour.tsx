"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { driver, type Driver } from "driver.js";
import { buildTourSteps, TOUR_DONE_FLAG } from "./tourSteps";
import { requestProjectJournal } from "./journalIntent";

type Bars =
  | { kind: "hidden" }
  | { kind: "full" }
  | { kind: "rect"; top: number; left: number; width: number; height: number };

const PAD = 8;

function actionSatisfied(index: number, projectCount: number, journalCount: number): boolean {
  if (index === 0) return projectCount > 0;
  if (index === 1) return journalCount > 0;
  return true;
}

export default function MakerTour({
  projectCount,
  journalCount,
  firstProjectId,
  autoStart,
  forceStart = false,
}: {
  projectCount: number;
  journalCount: number;
  firstProjectId: string | null;
  autoStart: boolean;
  forceStart?: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const driverRef = useRef<Driver | null>(null);
  const countsRef = useRef({ projectCount, journalCount, firstProjectId });
  const selectorRef = useRef<string | null>(null);
  const advancedRef = useRef<string | null>(null);
  const [bars, setBars] = useState<Bars>({ kind: "hidden" });

  useEffect(() => {
    countsRef.current = { projectCount, journalCount, firstProjectId };
  }, [projectCount, journalCount, firstProjectId]);

  const finish = useCallback(() => {
    try {
      localStorage.setItem(TOUR_DONE_FLAG, "yes");
    } catch {
      // A blocked store must never break the page.
    }
    driverRef.current?.destroy();
    driverRef.current = null;
    selectorRef.current = null;
    setBars({ kind: "hidden" });
  }, []);

  const paintBars = useCallback(() => {
    if (!driverRef.current?.isActive()) {
      setBars({ kind: "hidden" });
      return;
    }
    if (typeof document !== "undefined" && document.querySelector(".game-popup-backdrop")) {
      setBars({ kind: "hidden" });
      return;
    }
    const selector = selectorRef.current;
    if (!selector) {
      setBars({ kind: "full" });
      return;
    }
    const target = document.querySelector(selector);
    if (!target) {
      setBars({ kind: "full" });
      return;
    }
    const box = target.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) {
      setBars({ kind: "full" });
      return;
    }
    setBars({
      kind: "rect",
      top: Math.max(0, box.top - PAD),
      left: Math.max(0, box.left - PAD),
      width: box.width + PAD * 2,
      height: box.height + PAD * 2,
    });
  }, []);

  const start = useCallback(() => {
    if (driverRef.current || typeof window === "undefined") return;
    const tour = driver({
      showProgress: true,
      animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      popoverClass: "tour-popover",
      overlayOpacity: 0,
      allowClose: true,
      steps: buildTourSteps().map((step) => ({
        ...(step.element ? { element: step.element } : {}),
        ...(step.waitForElement ? { waitForElement: step.waitForElement } : {}),
        popover: {
          title: step.popover.title,
          description: step.popover.description,
          showProgress: true,
        },
      })),
      onHighlighted: (_element, step) => {
        selectorRef.current = (step as { element?: string }).element ?? null;
        paintBars();
      },
      onNextClick: () => {
        const index = tour.getActiveIndex() ?? -1;
        const { projectCount: projects, journalCount: journals, firstProjectId: first } =
          countsRef.current;
        if (actionSatisfied(index, projects, journals)) {
          tour.moveNext();
          return;
        }
        if (index === 0) {
          const next = new URLSearchParams(params.toString());
          next.set("ship", "1");
          router.push(`/me?${next.toString()}`);
        } else if (index === 1 && first) {
          requestProjectJournal(first);
        }
      },
      onCloseClick: () => finish(),
      onDoneClick: () => finish(),
    });
    driverRef.current = tour;
    tour.drive();
  }, [finish, paintBars, params, router]);

  useEffect(() => {
    if ((!autoStart && !forceStart) || driverRef.current) return;
    let dismissed = false;
    try {
      dismissed = !forceStart && localStorage.getItem(TOUR_DONE_FLAG) !== null;
    } catch {
      dismissed = false;
    }
    if (!dismissed) start();
  }, [autoStart, forceStart, start]);

  useEffect(() => {
    const tour = driverRef.current;
    if (!tour || !tour.isActive()) return;
    const index = tour.getActiveIndex() ?? -1;
    const key = `${index}:${projectCount}:${journalCount}`;
    if (index >= 0 && index <= 1 && actionSatisfied(index, projectCount, journalCount) && advancedRef.current !== key) {
      advancedRef.current = key;
      tour.moveNext();
    }
  }, [projectCount, journalCount]);

  useEffect(() => {
    const frame = requestAnimationFrame(paintBars);
    window.addEventListener("scroll", paintBars, { passive: true });
    window.addEventListener("resize", paintBars);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", paintBars);
      window.removeEventListener("resize", paintBars);
    };
  }, [paintBars]);

  useEffect(() => () => {
    driverRef.current?.destroy();
    driverRef.current = null;
  }, []);

  if (bars.kind === "hidden") return null;
  if (bars.kind === "full") return <div className="tour-dim" style={{ inset: 0 }} aria-hidden="true" />;
  const { top, left, width, height } = bars;
  const viewportWidth = typeof window === "undefined" ? 0 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 0 : window.innerHeight;
  return (
    <>
      <div className="tour-dim" style={{ left: 0, top: 0, width: viewportWidth, height: top }} aria-hidden="true" />
      <div className="tour-dim" style={{ left: 0, top: top + height, width: viewportWidth, height: Math.max(0, viewportHeight - top - height) }} aria-hidden="true" />
      <div className="tour-dim" style={{ left: 0, top, width: left, height }} aria-hidden="true" />
      <div className="tour-dim" style={{ left: left + width, top, width: Math.max(0, viewportWidth - left - width), height }} aria-hidden="true" />
    </>
  );
}
