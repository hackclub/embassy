"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";

const batchSize = 12;

export default function ShopGrid({ children }: { children: ReactNode }) {
  const cards = Children.toArray(children);
  const [shownCount, setShownCount] = useState(batchSize);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const hasMore = shownCount < cards.length;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShownCount((current) => current + batchSize);
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, shownCount]);

  return (
    <>
      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        {cards.slice(0, shownCount)}
      </div>
      {hasMore && <div ref={sentinelRef} aria-hidden="true" className="h-px" />}
    </>
  );
}
