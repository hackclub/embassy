"use client";

import { useCallback, useEffect, useRef } from "react";
import { driver, type Driver } from "driver.js";
import { buildTourSteps, TOUR_DONE_FLAG } from "./tourSteps";

function actionSatisfied(index: number, projectCount: number, journalCount: number): boolean {
  if (index === 0) return projectCount > 0;
  if (index === 1) return journalCount > 0;
  return true;
}

export default function MakerTour({
  projectCount,
  journalCount,
  autoStart,
}: {
  projectCount: number;
  journalCount: number;
  autoStart: boolean;
}) {
  const driverRef = useRef<Driver | null>(null);
  const countsRef = useRef({ projectCount, journalCount });
  const advancedRef = useRef<string | null>(null);

  useEffect(() => {
    countsRef.current = { projectCount, journalCount };
  }, [projectCount, journalCount]);

  const finish = useCallback(() => {
    try {
      localStorage.setItem(TOUR_DONE_FLAG, "yes");
    } catch {
      // A blocked store must never break the page.
    }
    driverRef.current?.destroy();
    driverRef.current = null;
  }, []);

  const start = useCallback(() => {
    if (driverRef.current || typeof window === "undefined") return;
    const tour = driver({
      showProgress: true,
      animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      popoverClass: "tour-popover",
      overlayOpacity: 0.6,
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
      onNextClick: () => {
        const index = tour.getActiveIndex() ?? -1;
        const { projectCount: projects, journalCount: journals } = countsRef.current;
        if (actionSatisfied(index, projects, journals)) tour.moveNext();
      },
      onCloseClick: () => finish(),
      onDoneClick: () => finish(),
    });
    driverRef.current = tour;
    tour.drive();
  }, [finish]);

  useEffect(() => {
    if (!autoStart || driverRef.current) return;
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(TOUR_DONE_FLAG) !== null;
    } catch {
      dismissed = false;
    }
    if (!dismissed) start();
  }, [autoStart, start]);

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

  useEffect(() => () => {
    driverRef.current?.destroy();
    driverRef.current = null;
  }, []);

  return (
    <button type="button" onClick={start} className="gl-btn-quiet">
      Take the tour
    </button>
  );
}
