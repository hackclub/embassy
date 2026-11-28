"use client";

import { useState } from "react";
import { ClockIcon } from "./cardFinish";
import ProjectForm from "./ProjectForm";
import type { ProjectDraft } from "./projectDraft";
import { formatTrackedHours, type ProjectCardData } from "./ProjectCard";

export default function EditProjectPanel({
  project,
  onSaved,
}: {
  project: ProjectCardData;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<ProjectDraft | null>(null);
  const thumbnailUrl = draft ? draft.thumbnailUrl : project.thumbnailUrl;
  const title = draft ? draft.title : project.title;
  const description = draft
    ? (draft.description ?? project.github?.description)
    : (project.description ?? project.github?.description);
  const hours = formatTrackedHours(project.hackatimeHours);

  return (
    <>
      <div
        aria-hidden="true"
        className="mt-4 overflow-hidden rounded-xl bg-black/10 font-polysans shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)] dark:bg-black/30"
      >
        <div className="aspect-[16/9]">
          {thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbnailUrl}
              alt=""
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="flex h-full items-center justify-center font-pixel-hackers text-sm text-govuk-text-muted">
              add a screenshot below
            </span>
          )}
        </div>
        <div className="bg-white/45 px-3 py-2.5 dark:bg-black/35">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate font-pixel-hackers text-lg leading-tight">
              {title || "untitled"}
            </p>
            {hours && (
              <span className="flex shrink-0 items-center gap-1 font-inconsolata text-xs tabular-nums text-govuk-text-muted">
                <ClockIcon />
                {hours}
              </span>
            )}
          </div>
          <p className="mt-0.5 line-clamp-2 text-sm text-govuk-text-muted">
            {description || "No description yet."}
          </p>
        </div>
      </div>
      <div className="mt-5">
        <ProjectForm
          projectId={project.id}
          modern
          defaultValues={{
            title: project.title,
            description: project.description ?? undefined,
            githubUrl: project.githubUrl ?? undefined,
            demoUrl: project.demoUrl ?? undefined,
            journalUrl: project.journalUrl ?? undefined,
            hackatimeProjects: project.hackatimeProjects,
            aiDeclaration: project.aiDeclaration ?? undefined,
            thumbnailUrl: project.thumbnailUrl,
            track: project.track,
          }}
          onDraftChange={setDraft}
          onSuccess={onSaved}
        />
      </div>
    </>
  );
}
