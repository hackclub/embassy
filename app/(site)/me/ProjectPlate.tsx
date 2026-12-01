"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ClockIcon, slickPanelClass } from "./cardFinish";
import { outcomeClassFor, outcomeFor, outcomeVariantFor } from "./noticeModel";
import { formatTrackedHours, type ProjectCardData } from "./ProjectCard";

type Members = NonNullable<ProjectCardData["members"]>;

function TeamTime({
  viewerHours,
  members,
}: {
  viewerHours: number | null;
  members: Members;
}) {
  const teamHours =
    members.reduce((sum, member) => sum + (member.hours ?? 0), 0) || null;
  return (
    <span
      className="group relative cursor-help"
      tabIndex={0}
      aria-label="Tracked hours per team member"
    >
      {formatTrackedHours(viewerHours) ?? "0h"}
      <span aria-hidden="true"> / </span>
      {formatTrackedHours(teamHours) ?? "0h"}
      <span
        role="tooltip"
        className="invisible absolute right-0 bottom-[calc(100%+8px)] z-20 flex min-w-44 flex-col gap-1.5 rounded-xl bg-[#fdf8fa] p-3 text-govuk-black opacity-0 shadow-[0_4px_14px_rgba(0,0,0,0.25)] transition-opacity group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:bg-[#1f1b22] dark:text-white"
      >
        <span className="text-[0.6875rem] uppercase tracking-[0.1em] text-govuk-text-muted">
          Tracked time
        </span>
        {members.map((member) => (
          <span key={member.userId} className="flex justify-between gap-3">
            <span className="text-govuk-text-muted">{member.displayName}</span>
            <span className="font-bold">
              {formatTrackedHours(member.hours) ?? "0h"}
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}

function MemberAvatars({ members }: { members: Members }) {
  return (
    <div className="flex items-center -space-x-1.5">
      {members.map((member) =>
        member.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={member.id}
            src={member.avatarUrl}
            alt={member.displayName}
            width={24}
            height={24}
            decoding="async"
            className="h-5 w-5 rounded-full bg-govuk-grey-1 object-cover ring-2 ring-white/80 dark:ring-black/60"
          />
        ) : (
          <span
            key={member.id}
            aria-hidden="true"
            className="flex h-5 w-5 items-center justify-center rounded-full bg-govuk-grey-1 font-inconsolata text-xs font-bold text-govuk-black ring-2 ring-white/80 dark:ring-black/60"
          >
            {(member.displayName[0] ?? "?").toUpperCase()}
          </span>
        ),
      )}
    </div>
  );
}

export default function ProjectPlate({
  project,
  href,
  submitted,
  justCreated,
}: {
  project: ProjectCardData;
  href: string;
  submitted: boolean;
  justCreated: boolean;
}) {
  const outcome = outcomeFor(project);
  const blurb = project.description ?? project.github?.description ?? null;
  const shippingHours = formatTrackedHours(project.hackatimeHours);
  const team =
    project.members && project.members.length > 1 ? project.members : null;

  const thumbnail = project.thumbnailUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={project.thumbnailUrl}
      alt=""
      loading="lazy"
      decoding="async"
      className="h-full w-full object-cover"
    />
  ) : (
    <span className="flex h-full flex-col items-center justify-center gap-1 text-xs text-govuk-text-muted">
      no screenshot yet
      {!submitted && (
        <span className="text-[0.6875rem] opacity-70">open to add one</span>
      )}
    </span>
  );

  return (
    <article
      className={`${slickPanelClass} project-plate relative flex flex-col overflow-hidden transition-shadow hover:shadow-[0_4px_16px_rgba(0,0,0,0.08)]`}
      data-status={project.submissionStatus ?? "DRAFT"}
      data-just-created={justCreated || undefined}
      data-tour={justCreated ? "new-project-card" : undefined}
    >
      <div className="relative aspect-[16/9] overflow-hidden border-b border-black/10 bg-black/[0.04] dark:border-white/10 dark:bg-white/[0.04]">
        {thumbnail}
        {outcome && (
          <Badge
            variant={outcomeVariantFor(project)}
            className={`boarding-badge pointer-events-none absolute top-2 left-2 ${outcomeClassFor(project)}`}
          >
            {outcome}
          </Badge>
        )}
      </div>

      <div className="flex flex-1 flex-col px-3.5 pt-3 pb-3">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="min-w-0 truncate text-sm font-medium leading-tight">
            <Link
              href={href}
              className="after:absolute after:inset-0 after:content-[''] hover:underline"
            >
              {project.title}
            </Link>
          </h3>
          {(shippingHours || project.viewerHours != null) && (
            <span className="relative z-10 flex shrink-0 items-center gap-1 font-inconsolata text-xs tabular-nums text-govuk-text-muted">
              <ClockIcon />
              {team && project.teamHours != null ? (
                <TeamTime
                  viewerHours={project.viewerHours ?? null}
                  members={team}
                />
              ) : (
                shippingHours
              )}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-govuk-text-muted">
          {blurb || "No description yet."}
        </p>
        {(project.github || team) && (
          <div className="mt-1.5 flex items-center justify-between gap-3">
            {project.github ? (
              <p className="min-w-0 truncate font-inconsolata text-xs lowercase text-govuk-text-muted">
                {project.github.owner}/{project.github.repo}
              </p>
            ) : (
              <span />
            )}
            {team && <MemberAvatars members={team} />}
          </div>
        )}
      </div>
    </article>
  );
}
