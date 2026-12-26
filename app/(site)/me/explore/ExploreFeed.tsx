"use client";

import { useEffect, useRef, useState } from "react";
import { projectTileGridClass } from "../ProjectTile";
import ExploreCard from "./ExploreCard";
import { loadMoreExploreProjects } from "./actions";
import type { ExploreSort } from "./exploreData";
import type { ViewerPage } from "./votes";

export default function ExploreFeed({
  initialPage,
  following = false,
  sort = "newest",
}: {
  initialPage: ViewerPage;
  following?: boolean;
  sort?: ExploreSort;
}) {
  const [projects, setProjects] = useState(initialPage.projects);
  const [nextCursor, setNextCursor] = useState(initialPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !nextCursor || failed) return;
    const observer = new IntersectionObserver(
      async ([entry]) => {
        if (!entry?.isIntersecting || loadingRef.current) return;
        loadingRef.current = true;
        setLoading(true);
        try {
          const page = await loadMoreExploreProjects(nextCursor, following, sort);
          setProjects((current) => {
            const seen = new Set(current.map((project) => project.id));
            return [
              ...current,
              ...page.projects.filter((project) => !seen.has(project.id)),
            ];
          });
          setNextCursor(page.nextCursor);
        } catch {
          setFailed(true);
        } finally {
          loadingRef.current = false;
          setLoading(false);
        }
      },
      { rootMargin: "0px 0px 120px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [nextCursor, failed, following, sort]);

  return (
    <>
      <div className={projectTileGridClass}>
        {projects.map((project) => (
          <ExploreCard key={project.id} project={project} />
        ))}
      </div>
      <div
        ref={sentinelRef}
        aria-live="polite"
        className="flex justify-center py-8 text-sm text-govuk-text-muted"
      >
        {loading && "loading more…"}
        {failed && (
          <button
            type="button"
            onClick={() => setFailed(false)}
            className="underline underline-offset-4"
          >
            couldn&apos;t load more, try again
          </button>
        )}
        {!nextCursor && !loading && projects.length > 0 && "that's everything"}
      </div>
    </>
  );
}
