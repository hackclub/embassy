"use client";

import ProjectPlate from "./ProjectPlate";
import { projectHref } from "./projectHref";
import type { RepoMeta } from "@/lib/github";
import type { ProjectTrack } from "@/lib/project-track";

export type SubmissionStatus =
  "DRAFT" | "SUBMITTED" | "FRAUD_REVIEW" | "ACCEPTED" | "REJECTED";

export type ProjectCardData = {
  id: string;
  title: string;
  description: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  journalUrl: string | null;
  hackatimeProjects: string[];
  aiDeclaration: string | null;
  thumbnailUrl: string | null;
  zineUrl: string | null;
  track: ProjectTrack;
  submissionStatus: SubmissionStatus | null;
  reviewReason: string | null;
  hackatimeHours: number | null;
  ariSendError: string | null;
  creditsAwarded: number | null;
  zineBonus?: boolean;
  ariDecision: string | null;
  unifiedError: string | null;
  members?: {
    id: string;
    userId: string;
    role: string;
    slackId: string | null;
    displayName: string;
    avatarUrl: string | null;
    claimNames: string[];
    hours: number | null;
  }[];
  viewerHours?: number | null;
  teamHours?: number | null;
  viewerIsOwner?: boolean;
  github?: RepoMeta;
};

export function formatTrackedHours(hours: number | null): string | null {
  if (hours === null || !Number.isFinite(hours)) return null;
  if (hours <= 0) return "0h";
  const whole = Math.floor(hours);
  const minutes = Math.round((hours - whole) * 60);
  if (minutes === 60) return `${whole + 1}h`;
  if (whole === 0) return minutes < 1 ? null : `${minutes}m`;
  return minutes === 0 ? `${whole}h` : `${whole}h ${minutes}m`;
}

export function SubmitReceipt({ ok }: { ok: string }) {
  return (
    <div className="boarding-submitted" data-tone="good">
      <p className="boarding-notif-head">Submitted</p>
      <p className="boarding-submitted-body">{ok}</p>
    </div>
  );
}

export default function ProjectCard({
  project,
  justCreated = false,
}: {
  project: ProjectCardData;
  justCreated?: boolean;
}) {
  const submitted =
    project.submissionStatus === "SUBMITTED" ||
    project.submissionStatus === "ACCEPTED";

  return (
    <ProjectPlate
      project={project}
      href={projectHref(project.id)}
      submitted={submitted}
      justCreated={justCreated}
    />
  );
}
