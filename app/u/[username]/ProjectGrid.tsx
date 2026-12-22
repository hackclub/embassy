'use client';

import { useState } from 'react';
import type { PublicProject } from '@/lib/profile/publicProfile';
import ProjectCard from './ProjectCard';
import { buttonClass } from './surfaces';

// one row, so the whole profile fits a laptop screen
const perPage = 3;

export default function ProjectGrid({
  projects,
  headingClass
}: {
  projects: PublicProject[];
  headingClass: string;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(projects.length / perPage));
  const current = Math.min(page, pages - 1);
  const shown = projects.slice(current * perPage, (current + 1) * perPage);
  return (
    <section aria-label="Projects" className="flex flex-col gap-3">
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 className={headingClass}>Projects</h2>
        {pages > 1 ? (
          <div className="flex items-center gap-2 text-sm">
            <button
              type="button"
              aria-label="Previous projects"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
              className={buttonClass}
            >
              &#8592;
            </button>
            <span aria-live="polite">
              {current + 1} / {pages}
            </span>
            <button
              type="button"
              aria-label="Next projects"
              disabled={current === pages - 1}
              onClick={() => setPage(current + 1)}
              className={buttonClass}
            >
              &#8594;
            </button>
          </div>
        ) : null}
      </div>
      {projects.length === 0 ? (
        <p className="text-sm text-govuk-text-muted">Nothing shipped yet.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          {shown.map((project, index) => (
            <ProjectCard key={current * perPage + index} project={project} />
          ))}
        </div>
      )}
    </section>
  );
}
