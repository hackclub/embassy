"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { driver, type Driver } from "driver.js";
import { buildTourSteps, TOUR_DONE_FLAG } from "./tourSteps";
import { requestProjectJournal } from "./journalIntent";
import { onShipDemoTorn } from "./shipDemoIntent";

type Bars =
  | { kind: "hidden" }
  | { kind: "full" }
  | { kind: "rect"; top: number; left: number; width: number; height: number };

export type BarGeometry = { left: number; top: number; width: number; height: number };

export function spotlightBars(
  rect: { top: number; left: number; width: number; height: number },
  viewportWidth: number,
  viewportHeight: number,
): [BarGeometry, BarGeometry, BarGeometry, BarGeometry] {
  const { top, left, width, height } = rect;
  return [
    { left: 0, top: 0, width: viewportWidth, height: top },
    { left: 0, top: top + height, width: viewportWidth, height: Math.max(0, viewportHeight - top - height) },
    { left: 0, top, width: left, height },
    { left: left + width, top, width: Math.max(0, viewportWidth - left - width), height },
  ];
}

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
  const advancedRef = useRef<string | null>(null);
  const [bars, setBars] = useState<Bars>({ kind: "hidden" });

  useEffect(() => {
    countsRef.current = { projectCount, journalCount, firstProjectId };
  }, [projectCount, journalCount, firstProjectId]);

  useEffect(() => {
    countsRef.current = { projectCount, journalCount };
  }, [projectCount, journalCount]);

  const finish = useCallback(() => {
    try {
      localStorage.setItem(TOUR_DONE_FLAG, "yes");
    } catch {
      // A blocked store must never break the page.
    }
    if (typeof document !== "undefined") delete document.body.dataset.tourShipDemo;
    driverRef.current?.destroy();
    driverRef.current = null;
    setBars({ kind: "hidden" });
  }, []);

  const paintBars = useCallback(() => {
    const tour = driverRef.current;
    if (!tour?.isActive()) {
      driverRef.current = null;
      setBars((current) => (current.kind === "hidden" ? current : { kind: "hidden" }));
      return;
    }
    let next: Bars = { kind: "hidden" };
    if (typeof document !== "undefined" && !document.querySelector(".game-popup-backdrop")) {
      const index = tour.getActiveIndex() ?? -1;
      let selector = buildTourSteps()[index]?.element ?? null;
      if (
        index === 0 &&
        selector &&
        !document.querySelector(selector) &&
        document.querySelector(".ship-panel")
      ) {
        selector = ".ship-panel";
      }
      if (!selector) {
        next = { kind: "full" };
      } else {
        const target = document.querySelector(selector);
        if (!target) {
          next = { kind: "full" };
        } else {
          const box = target.getBoundingClientRect();
          if (box.width === 0 && box.height === 0) {
            next = { kind: "full" };
          } else {
            next = {
              kind: "rect",
              top: Math.max(0, box.top - PAD),
              left: Math.max(0, box.left - PAD),
              width: box.width + PAD * 2,
              height: box.height + PAD * 2,
            };
          }
        }
      }
    }
    setBars((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, []);

  const start = useCallback(() => {
    if (driverRef.current || typeof window === "undefined") return;
    const { projectCount: projects, journalCount: journals } = countsRef.current;
    const firstOpen = projects > 0 ? (journals > 0 ? 2 : 1) : 0;
    const tour = driver({
      showProgress: true,
      animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      popoverClass: "tour-popover",
      overlayOpacity: 0,
      overlayClickBehavior: "none",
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
      onHighlighted: () => {
        if (typeof document !== "undefined") {
          const tour = driverRef.current;
          const index = tour?.getActiveIndex() ?? -1;
          if (index === 2) {
            document.body.dataset.tourShipDemo = "yes";
          } else {
            delete document.body.dataset.tourShipDemo;
          }
        }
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
    tour.drive(firstOpen);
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
    const observer = new MutationObserver(paintBars);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    const stopShipDemo = onShipDemoTorn(() => {
      const tour = driverRef.current;
      if (tour?.isActive() && (tour.getActiveIndex() ?? -1) === 2) tour.moveNext();
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", paintBars);
      window.removeEventListener("resize", paintBars);
      observer.disconnect();
      stopShipDemo();
    };
  }, [paintBars]);

  useEffect(() => () => {
    if (typeof document !== "undefined") delete document.body.dataset.tourShipDemo;
    driverRef.current?.destroy();
    driverRef.current = null;
  }, []);

  if (bars.kind === "hidden") return null;
  if (bars.kind === "full") return <div className="tour-dim" style={{ inset: 0 }} aria-hidden="true" />;
  const [north, south, west, east] = spotlightBars(bars, window.innerWidth, window.innerHeight);
  return (
    <>
      <div className="tour-dim" style={north} aria-hidden="true" />
      <div className="tour-dim" style={south} aria-hidden="true" />
      <div className="tour-dim" style={west} aria-hidden="true" />
      <div className="tour-dim" style={east} aria-hidden="true" />
    </>
  );
}
