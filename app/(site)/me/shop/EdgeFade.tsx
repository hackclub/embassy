"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./edgeFade.module.css";

// softens the shop where it runs under the edges of the window. each edge stays clear while
// there is nothing past it, so the first and last rows are sharp
export default function EdgeFade({ children }: { children: React.ReactNode }) {
  const startRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [past, setPast] = useState({ start: false, end: false });

  useEffect(() => {
    const start = startRef.current;
    const end = endRef.current;
    if (!start || !end) return;
    const observer = new IntersectionObserver((changes) => {
      for (const { target, isIntersecting } of changes) {
        setPast((was) => ({ ...was, [target === start ? "start" : "end"]: !isIntersecting }));
      }
    });
    observer.observe(start);
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div ref={startRef} aria-hidden="true" className="pointer-events-none absolute top-0 h-6 w-px" />
      {children}
      <div ref={endRef} aria-hidden="true" className="h-px" />
      <div aria-hidden="true" data-on={past.start} className={`${styles.edge} ${styles.top}`} />
      <div aria-hidden="true" data-on={past.end} className={`${styles.edge} ${styles.bottom}`} />
    </>
  );
}
