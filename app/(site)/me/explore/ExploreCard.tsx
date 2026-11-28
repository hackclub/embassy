import { ClockIcon, slickPanelClass, slickPillClass } from "../cardFinish";
import type { ExploreProject } from "./exploreData";

export default function ExploreCard({ project }: { project: ExploreProject }) {
  const href = project.demoUrl ?? project.githubUrl;
  const panelClass = `${slickPanelClass} relative flex flex-col overflow-hidden transition-shadow hover:shadow-[0_4px_16px_rgba(0,0,0,0.08)] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue`;
  const body = (
    <>
      <div className="relative aspect-[16/9] overflow-hidden border-b border-black/10 bg-black/[0.04] dark:border-white/10 dark:bg-white/[0.04]">
        {project.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={project.thumbnailUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full items-center justify-center text-xs text-govuk-text-muted">
            no screenshot yet
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col px-3.5 pt-3 pb-3">
        <h2 className="min-w-0 truncate text-sm font-medium leading-tight">
          {project.title}
        </h2>
        <p className="mt-0.5 truncate text-xs text-govuk-text-muted">
          by @{project.author}
        </p>
        {project.description && (
          <p className="mt-2 line-clamp-3 text-xs">{project.description}</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {project.hours != null && (
            <span className={`${slickPillClass} flex items-center gap-1`}>
              <ClockIcon />
              {project.hours}h
            </span>
          )}
          <span className={slickPillClass}>
            <span aria-hidden="true">⇧ </span>
            {project.votes}
            <span className="sr-only">
              {project.votes === 1 ? " upvote" : " upvotes"}
            </span>
          </span>
          <span className={slickPillClass}>{project.track}</span>
        </div>
      </div>
    </>
  );

  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={panelClass}
    >
      {body}
    </a>
  ) : (
    <article className={panelClass}>{body}</article>
  );
}
