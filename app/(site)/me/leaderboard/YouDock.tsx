"use client";

import { useEffect, useState, type ReactNode } from "react";
import { YOUR_PLACE } from "./boardText";

// your row at the bottom edge, stepping aside while your row in the list is on screen
export default function YouDock({
  inList,
  beside,
  children,
}: {
  inList: boolean;
  // the winner card takes the right column, so keep under the list
  beside: boolean;
  children: ReactNode;
}) {
  const [seen, setSeen] = useState(inList);

  useEffect(() => {
    const own = document.getElementById(YOUR_PLACE);
    if (!own) return;
    const observer = new IntersectionObserver(
      ([entry]) => setSeen(entry!.isIntersecting),
      { threshold: 0.9 },
    );
    observer.observe(own);
    return () => observer.disconnect();
  }, [inList]);

  const edges = `fixed sm:inset-x-10 md:inset-x-24 lg:inset-x-40 ${seen ? "invisible" : ""}`;
  const columns = `mx-auto grid max-w-7xl gap-6 ${beside ? "lg:grid-cols-[minmax(0,1fr)_260px]" : ""}`;

  // fixed, not sticky: the backdrop around these pages clips, which unsticks
  return (
    <>
      <div aria-hidden="true" className="h-16" />
      {/* plain page under the row, so no list shows there; on a phone the corner links sit on it */}
      <div
        aria-hidden="true"
        className={`${edges} pointer-events-none inset-x-0 bottom-0 z-10`}
      >
        <div className={columns}>
          <div className="h-7 bg-govuk-white" />
        </div>
      </div>
      <div
        className={`${edges} pointer-events-none inset-x-4 bottom-7 z-20`}
      >
        <div className={columns}>
          <div
            aria-label="Your place"
            role="region"
            className="pointer-events-auto min-w-0 font-polysans"
          >
            {children}
          </div>
        </div>
      </div>
    </>
  );
}
