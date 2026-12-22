"use client";

import { tagPlainClass, tagSolidClass } from "./cardFinish";
import { outcomeFor } from "./noticeModel";
import { formatTrackedHours, type ProjectCardData } from "./ProjectCard";
import ProjectTile from "./ProjectTile";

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
  justCreated,
}: {
  project: ProjectCardData;
  href: string;
  justCreated: boolean;
}) {
  const outcome = outcomeFor(project);
  const blurb = project.description ?? project.github?.description ?? null;
  const shippingHours = formatTrackedHours(project.hackatimeHours);
  const team =
    project.members && project.members.length > 1 ? project.members : null;

  return (
    <ProjectTile
      title={project.title}
      href={href}
      thumbnailUrl={project.thumbnailUrl}
      description={blurb}
      className="project-plate"
      data-status={project.submissionStatus ?? "DRAFT"}
      data-just-created={justCreated || undefined}
      data-tour={justCreated ? "new-project-card" : undefined}
      hours={
        team && project.teamHours != null ? (
          <TeamTime viewerHours={project.viewerHours ?? null} members={team} />
        ) : (
          shippingHours
        )
      }
      tag={
        outcome && (
          <span
            className={`block rounded px-2 py-0.5 text-xs font-medium ${
              project.submissionStatus === "ACCEPTED" ? tagSolidClass : tagPlainClass
            }`}
          >
            {outcome}
          </span>
        )
      }
      footer={team && <MemberAvatars members={team} />}
    />
  );
}
