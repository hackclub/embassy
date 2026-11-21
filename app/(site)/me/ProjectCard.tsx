"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import TicketStub from "./TicketStub";
import TicketDialog from "./TicketDialog";
import SubmitProjectForm, {
  emptyShipFields,
  type ShipFields,
} from "./SubmitProjectForm";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { deleteProjectAction } from "@/app/actions/me";
import {
  submitProjectAction,
  type SubmitFormState,
} from "@/app/actions/submissions";
import CollaboratorsPanel from "./CollaboratorsPanel";
import { outcomeClassFor, outcomeFor, outcomeVariantFor } from "./noticeModel";
import { onProjectEditRequest } from "./editIntent";

import type { RepoMeta } from "@/lib/github";
import type { ProjectTrack } from "@/lib/project-track";
import { Badge } from "@/components/ui/badge";

export type SubmissionStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "FRAUD_REVIEW"
  | "ACCEPTED"
  | "REJECTED";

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
  track: ProjectTrack;
  submissionStatus: SubmissionStatus | null;
  reviewReason: string | null;
  hackatimeHours: number | null;
  ariSendError: string | null;
  creditsAwarded: number | null;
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

type Dialog = "edit" | "submit" | "team" | null;

export function formatTrackedHours(hours: number | null): string | null {
  if (hours === null || !Number.isFinite(hours)) return null;
  if (hours <= 0) return "0h";
  const whole = Math.floor(hours);
  const minutes = Math.round((hours - whole) * 60);
  if (minutes === 60) return `${whole + 1}h`;
  if (whole === 0) return minutes < 1 ? null : `${minutes}m`;
  return minutes === 0 ? `${whole}h` : `${whole}h ${minutes}m`;
}

function TeamTime({
  viewerHours,
  members,
}: {
  viewerHours: number | null;
  members: NonNullable<ProjectCardData["members"]>;
}) {
  const teamHours = members.reduce((sum, m) => sum + (m.hours ?? 0), 0) || null;
  return (
    <span
      className="team-time"
      tabIndex={0}
      aria-label="Tracked hours per team member"
    >
      <span className="team-time-ratio">
        {formatTrackedHours(viewerHours) ?? "0h"}
        <span aria-hidden="true"> / </span>
        {formatTrackedHours(teamHours) ?? "0h"}
      </span>
      <span className="team-time-tip" role="tooltip">
        <span className="team-time-tip-head">Tracked time</span>
        {members.map((m) => (
          <span key={m.userId} className="team-time-row">
            <span className="team-time-name">{m.displayName}</span>
            <span className="team-time-value">
              {formatTrackedHours(m.hours) ?? "0h"}
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}

export function SubmitReceipt({ ok }: { ok: string }) {
  return (
    <div className="boarding-submitted" data-tone="good">
      <p className="boarding-notif-head">Submitted</p>
      <p className="boarding-submitted-body">{ok}</p>
    </div>
  );
}

function BoardingBarcode({ seed }: { seed: string }) {
  const bars = useMemo(() => {
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    const next = () => (h = (Math.imul(h, 1664525) + 1013904223) >>> 0);

    const out: Array<{ bar: boolean; modules: number }> = [];
    const RUNS = 21;
    for (let i = 0; i < RUNS; i++) {
      const guard = i === 0 || i === RUNS - 1;
      out.push({ bar: true, modules: guard ? 3 : 1 + (next() % 4) });
      out.push({ bar: false, modules: 1 });
    }
    return out;
  }, [seed]);

  return (
    <div className="boarding-barcode" aria-hidden="true">
      {bars.map((b, i) => (
        <span
          key={i}
          className={b.bar ? "boarding-bar" : "boarding-gap"}
          style={{ width: `${b.modules * 2}px` }}
        />
      ))}
    </div>
  );
}

export default function ProjectCard({
  project,
  justCreated = false,
  submissionsOpen = true,
}: {
  project: ProjectCardData;
  justCreated?: boolean;
  submissionsOpen?: boolean;
}) {
  const [dialog, setDialog] = useState<Dialog>(null);

  useEffect(
    () =>
      onProjectEditRequest((intent) => {
        if (intent.projectId === project.id) setDialog("edit");
      }),
    [project.id],
  );
  useBodyScrollLock(dialog !== null);

  const submitted =
    project.submissionStatus === "SUBMITTED" ||
    project.submissionStatus === "ACCEPTED";
  const fraudReview = project.submissionStatus === "FRAUD_REVIEW";

  const outcome = outcomeFor(project);
  const outcomeVariant = outcomeVariantFor(project);
  const outcomeClass = outcomeClassFor(project);
  const gh = project.github;
  const blurb = project.description ?? gh?.description ?? null;
  const modern = dialog !== null;
  const shippingHours = formatTrackedHours(project.hackatimeHours);

  const [cutPending, setCutPending] = useState(false);
  const [cutError, setCutError] = useState<string | null>(null);
  const [cutCode, setCutCode] = useState<string | null>(null);
  const [cutOk, setCutOk] = useState<string | null>(null);
  const [shipFields, setShipFields] = useState<ShipFields>(emptyShipFields);
  const [tearReset, setTearReset] = useState(0);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function closeDialog() {
    if (dialog === "submit") setTearReset((n) => n + 1);
    setDialog(null);
  }

  async function cutAndSubmit(): Promise<SubmitFormState> {
    setCutPending(true);
    setCutError(null);
    setCutCode(null);
    setCutOk(null);
    try {
      const formData = new FormData();
      formData.set("projectId", project.id);
      const textFields = {
        noteForReviewer: shipFields.note,
        description: shipFields.description,
        githubUrl: shipFields.githubUrl,
        demoUrl: shipFields.demoUrl,
        journalUrl: shipFields.journalUrl,
        journalHours: shipFields.journalHours,
        aiDeclaration: shipFields.aiDeclaration,
      };
      for (const [name, value] of Object.entries(textFields)) {
        const trimmed = value.trim();
        if (trimmed) formData.set(name, trimmed);
      }
      const thumbnail = shipFields.thumbnails[0];
      if (thumbnail) formData.set("thumbnailUrl", thumbnail);
      const result = await submitProjectAction(undefined, formData);
      if (result?.error) {
        setCutError(result.error);
        setCutCode(result.code ?? null);
      } else if (result?.ok) setCutOk(result.ok);
      return result;
    } catch {
      setCutError("Couldn't submit. Check your connection and try again.");
      setCutCode(null);
      return { error: "Couldn't submit. Try again." };
    } finally {
      setCutPending(false);
    }
  }

  const spoken = [cutError, cutOk].filter(Boolean).join(" ");

  return (
    <div
      className="boarding-pass"
      data-status={project.submissionStatus ?? "DRAFT"}
      data-just-created={justCreated || undefined}
    >
      <div className="boarding-main">
        {!submitted && (
          <button
            type="button"
            onClick={() => setDialog("edit")}
            className="boarding-open"
            aria-haspopup="dialog"
            aria-label={`Edit ${project.title}`}
          />
        )}
        <div className="boarding-content">
          <p className="sr-only" role="status">
            {spoken}
          </p>
          {outcome && (
            <div className="boarding-badge-row">
              <Badge
                variant={outcomeVariant}
                className={`boarding-badge ${outcomeClass}`}
              >
                {outcome}
              </Badge>
            </div>
          )}
          <h3 className="boarding-title">{project.title}</h3>
          <p className="boarding-description">
            {blurb || "No description yet."}
          </p>
          {gh && (
            <p className="boarding-repo">
              {gh.owner}/{gh.repo}
            </p>
          )}
          {project.members && project.members.length > 1 && (
            <div className="flex items-center gap-1.5">
              {project.members.map((member) =>
                member.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={member.id}
                    src={member.avatarUrl}
                    alt={member.displayName}
                    width={24}
                    height={24}
                    decoding="async"
                    className="h-6 w-6 rounded-full bg-govuk-grey-1 object-cover"
                  />
                ) : (
                  <span
                    key={member.id}
                    aria-hidden="true"
                    className="flex h-6 w-6 items-center justify-center rounded-full bg-govuk-grey-1 font-inconsolata text-xs font-bold text-govuk-black"
                  >
                    {(member.displayName[0] ?? "?").toUpperCase()}
                  </span>
                ),
              )}
            </div>
          )}
          {(shippingHours || project.viewerHours != null) && (
            <p className="boarding-hours">
              {project.teamHours != null &&
              project.members &&
              project.members.length > 1 ? (
                <TeamTime
                  viewerHours={project.viewerHours ?? null}
                  members={project.members}
                />
              ) : (
                shippingHours
              )}
            </p>
          )}
        </div>
        <div className="boarding-links">
          {!submitted && (
            <button type="button" onClick={() => setDialog("edit")}>
              Edit
            </button>
          )}
          <button type="button" onClick={() => setDialog("team")}>
            Team
          </button>
          {project.githubUrl && (
            <a
              href={project.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Code
            </a>
          )}
          {project.demoUrl && (
            <a href={project.demoUrl} target="_blank" rel="noopener noreferrer">
              Demo
            </a>
          )}
        </div>
        <BoardingBarcode seed={project.id} />
      </div>
      {!submitted && !fraudReview && submissionsOpen && (
        <TicketStub
          key={tearReset}
          title={project.title}
          pending={cutPending}
          onCut={() => {
            setCutError(null);
            setCutCode(null);
            setDialog("submit");
          }}
        />
      )}
      {dialog &&
        createPortal(
          <div
            className="game-popup-backdrop"
            onClick={closeDialog}
            role="presentation"
          >
            <TicketDialog
              variant="project"
              title={
                dialog === "edit" ? (
                  "Edit project"
                ) : dialog === "team" ? (
                  "Team"
                ) : (
                  <>
                    <span className="submit-caption">{project.title}</span>
                    Submit for review
                  </>
                )
              }
              className={dialog === "submit" ? "gl-modal--submit" : undefined}
              label={
                dialog === "edit"
                  ? "Edit project"
                  : dialog === "team"
                    ? `Team for ${project.title}`
                    : `Submit ${project.title}`
              }
              onClose={closeDialog}
            >
              {dialog === "submit" ? (
                cutOk ? (
                  <div className="gl-form">
                    <SubmitReceipt ok={cutOk} />
                    <div className="gl-footer">
                      <button
                        type="button"
                        className="gl-btn-primary"
                        onClick={closeDialog}
                      >
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  <SubmitProjectForm
                    project={project}
                    trackedHours={shippingHours ?? "0h"}
                    fields={shipFields}
                    onFieldsChange={(patch) =>
                      setShipFields((current) => ({ ...current, ...patch }))
                    }
                    pending={cutPending}
                    disabled={fraudReview}
                    error={cutError}
                    errorCode={cutCode}
                    onSubmit={async () => {
                      const result = await cutAndSubmit();
                      if (!result?.error) {
                        setShipFields((current) => ({ ...current, note: "" }));
                      }
                    }}
                    onEditProject={() => setDialog("edit")}
                  />
                )
              ) : dialog === "edit" ? (
                <div className={modern ? "mt-5" : undefined}>
                  <ProjectForm
                    projectId={project.id}
                    modern={modern}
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
                    onSuccess={() => setDialog(null)}
                  />
                </div>
              ) : dialog === "team" ? (
                <div className={modern ? "mt-5" : undefined}>
                  <CollaboratorsPanel
                    projectId={project.id}
                    members={project.members ?? []}
                    viewerIsOwner={Boolean(project.viewerIsOwner)}
                  />
                </div>
              ) : null}

              {dialog === "edit" && (
                <div
                  className={
                    modern
                      ? "gl-footer mt-5"
                      : "mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-govuk-grey-2 pt-3"
                  }
                >
                  {deleteError ? (
                    <p
                      role="alert"
                      className="w-full text-sm font-bold text-govuk-red"
                    >
                      {deleteError}
                    </p>
                  ) : null}
                  <form
                    action={async (formData) => {
                      if (
                        !window.confirm(
                          `Delete "${project.title}"?`,
                        )
                      ) {
                        return;
                      }
                      setDeleteError(null);
                      const result = await deleteProjectAction(formData);
                      if (result?.error) {
                        setDeleteError(result.error);
                        return;
                      }
                      setDialog(null);
                    }}
                  >
                    <input type="hidden" name="projectId" value={project.id} />
                    <button
                      type="submit"
                      className={
                        modern
                          ? "gl-btn-danger"
                          : "font-inconsolata text-sm font-bold uppercase text-govuk-red underline underline-offset-4 hover:opacity-80"
                      }
                    >
                      Delete project
                    </button>
                  </form>
                  {project.demoUrl && (
                    <a
                      href={project.demoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={
                        modern
                          ? "gl-btn-quiet"
                          : "pointer-events-auto font-inconsolata text-sm font-bold uppercase text-govuk-text-muted underline underline-offset-4 hover:text-govuk-black"
                      }
                    >
                      demo
                    </a>
                  )}
                </div>
              )}
            </TicketDialog>
          </div>,
          document.body,
        )}
    </div>
  );
}
