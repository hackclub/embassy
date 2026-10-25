"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import TicketStub from "./TicketStub";
import LogComposer from "./LogComposer";
import TicketDialog from "./TicketDialog";
import AutoGrowTextarea from "./AutoGrowTextarea";
import ImageUpload from "./ImageUpload";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { displayLogTitle, logDateLabel, previewLog } from "./logFormat";
import JournalPastImages from "./JournalPastImages";
import { deleteProjectAction } from "@/app/actions/me";
import {
  submitProjectAction,
  type SubmitFormState,
} from "@/app/actions/submissions";
import { SubmitError } from "./SubmitError";
import CollaboratorsPanel from "./CollaboratorsPanel";
import { outcomeClassFor, outcomeFor, outcomeVariantFor } from "./noticeModel";
import { onProjectEditRequest } from "./editIntent";
import { onProjectJournalRequest } from "./journalIntent";

import type { RepoMeta } from "@/lib/github";
import type { ProjectTrack } from "@/lib/project-track";
import { Badge } from "@/components/ui/badge";

export type SubmissionStatus = "DRAFT" | "SUBMITTED" | "ACCEPTED" | "REJECTED";

export type ProjectCardData = {
  id: string;
  title: string;
  description: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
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
  journalClosed: boolean;
  journalEntries: {
    id: string;
    title: string;
    content: string;
    entryDate: string;
    imageUrls: string[];
  }[];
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

type Dialog = "journal" | "edit" | "submit" | "team" | null;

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
  useEffect(
    () =>
      onProjectJournalRequest((intent) => {
        if (intent.projectId === project.id) setDialog("journal");
      }),
    [project.id],
  );
  useBodyScrollLock(dialog !== null);

  const submitted =
    project.submissionStatus === "SUBMITTED" ||
    project.submissionStatus === "ACCEPTED";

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
  const [note, setNote] = useState("");
  const [shipDescription, setShipDescription] = useState("");
  const [shipGithub, setShipGithub] = useState("");
  const [shipDemo, setShipDemo] = useState("");
  const [shipAi, setShipAi] = useState("");
  const [shipThumb, setShipThumb] = useState<string[]>([]);
  const [tearReset, setTearReset] = useState(0);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function closeDialog() {
    if (dialog === "submit") setTearReset((n) => n + 1);
    setDialog(null);
  }

  function openJournal() {
    setDialog("journal");
  }

  async function cutAndSubmit(): Promise<SubmitFormState> {
    setCutPending(true);
    setCutError(null);
    setCutCode(null);
    setCutOk(null);
    try {
      const formData = new FormData();
      formData.set("projectId", project.id);
      const trimmed = note.trim();
      if (trimmed) formData.set("noteForReviewer", trimmed);
      const desc = shipDescription.trim();
      if (desc) formData.set("description", desc);
      const github = shipGithub.trim();
      if (github) formData.set("githubUrl", github);
      const demo = shipDemo.trim();
      if (demo) formData.set("demoUrl", demo);
      const ai = shipAi.trim();
      if (ai) formData.set("aiDeclaration", ai);
      const thumb = shipThumb[0];
      if (thumb) formData.set("thumbnailUrl", thumb);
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
        <button
          type="button"
          onClick={openJournal}
          data-tour="open-journal"
          className="boarding-open"
          aria-haspopup="dialog"
          aria-label={`Open build log for ${project.title}`}
        />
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
          <span className="boarding-label">Open build log ↗</span>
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
      {!submitted && submissionsOpen && (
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
              variant={dialog === "journal" ? "paper" : "project"}
              className={
                dialog === "journal" ? "gl-modal--buildlog" : undefined
              }
              title={
                dialog === "journal" ? undefined : dialog === "edit" ? (
                  "Edit project"
                ) : dialog === "team" ? (
                  "Team"
                ) : (
                  <>
                    Submit{" "}
                    <span className="gl-title-subject">{project.title}</span>
                  </>
                )
              }
              label={
                dialog === "edit"
                  ? "Edit project"
                  : dialog === "team"
                    ? `Team for ${project.title}`
                    : dialog === "submit"
                      ? `Submit ${project.title}`
                      : `${project.title} build log`
              }
              onClose={closeDialog}
            >
              {dialog === "journal" && (
                <h2 className="gl-title gl-title--sheet">Build logs</h2>
              )}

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
                  <div className="gl-form">
                    {!project.description && (
                      <div className="gl-field">
                        <label
                          htmlFor={`ship-description-${project.id}`}
                          className="gl-label"
                        >
                          Description
                        </label>
                        <AutoGrowTextarea
                          id={`ship-description-${project.id}`}
                          rows={2}
                          value={shipDescription}
                          onChange={(e) => setShipDescription(e.target.value)}
                          placeholder="What does it do?"
                        />
                      </div>
                    )}
                    {!project.githubUrl && (
                      <div className="gl-field">
                        <label
                          htmlFor={`ship-github-${project.id}`}
                          className="gl-label"
                        >
                          Code URL
                        </label>
                        <input
                          id={`ship-github-${project.id}`}
                          type="url"
                          value={shipGithub}
                          onChange={(e) => setShipGithub(e.target.value)}
                          placeholder="https://github.com/you/your-project"
                          className="gl-input"
                        />
                      </div>
                    )}
                    {!project.demoUrl && (
                      <div className="gl-field">
                        <label
                          htmlFor={`ship-demo-${project.id}`}
                          className="gl-label"
                        >
                          Demo URL
                        </label>
                        <input
                          id={`ship-demo-${project.id}`}
                          type="url"
                          value={shipDemo}
                          onChange={(e) => setShipDemo(e.target.value)}
                          placeholder="https://your-project.demo.dev"
                          className="gl-input"
                        />
                      </div>
                    )}
                    {!project.thumbnailUrl && (
                      <div className="gl-field">
                        <ImageUpload
                          prefix="thumbnails"
                          label="Thumbnail"
                          hint="required to submit for review"
                          max={1}
                          value={shipThumb}
                          onChange={setShipThumb}
                          fieldClass="gl-input"
                          labelClass="gl-label"
                        />
                      </div>
                    )}
                    {!project.aiDeclaration && (
                      <div className="gl-field">
                        <label
                          htmlFor={`ship-ai-${project.id}`}
                          className="gl-label"
                        >
                          AI declaration{" "}
                          <span className="font-normal opacity-60">
                            (optional)
                          </span>
                        </label>
                        <AutoGrowTextarea
                          id={`ship-ai-${project.id}`}
                          rows={2}
                          value={shipAi}
                          onChange={(e) => setShipAi(e.target.value)}
                          placeholder="If you used AI to help build this, say how here (e.g. which tools, for what)."
                        />
                      </div>
                    )}
                    {project.hackatimeProjects.length === 0 && (
                      <div className="gl-field">
                        <p className="gl-label">Hackatime project link</p>
                        <p className="gl-empty">
                          No Hackatime project is linked yet. Pick the exact
                          Hackatime name so your hours can be verified.
                        </p>
                        <button
                          type="button"
                          className="gl-btn-quiet"
                          onClick={() => setDialog("edit")}
                        >
                          Edit project to link Hackatime
                        </button>
                      </div>
                    )}
                    {project.hackatimeProjects.length > 0 && (
                      <div className="gl-field">
                        <p className="gl-label">Hours to submit</p>
                        <p className="gl-note">
                          {shippingHours ? (
                            <strong>{shippingHours}</strong>
                          ) : (
                            <>
                              We couldn&apos;t read your time just now. It is
                              checked again when you submit.
                            </>
                          )}
                        </p>
                      </div>
                    )}
                    <div className="gl-field">
                      <label
                        htmlFor={`submit-note-${project.id}`}
                        className="gl-label"
                      >
                        Note to reviewer{" "}
                        <span className="font-normal opacity-60">
                          (optional)
                        </span>
                      </label>
                      <AutoGrowTextarea
                        id={`submit-note-${project.id}`}
                        rows={3}
                        value={note}
                        maxLength={2000}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Anything your reviewer should know. Where to look, what's demoable."
                      />
                    </div>
                    <form
                      action={async () => {
                        const result = await cutAndSubmit();
                        if (result?.error) {
                          setCutError(result.error);
                          setCutCode(result.code ?? null);
                        } else setNote("");
                      }}
                      className="gl-footer"
                    >
                      <button
                        type="submit"
                        className="gl-btn-primary"
                        disabled={cutPending}
                      >
                        {cutPending ? "Submitting…" : "Confirm submission"}
                      </button>
                    </form>
                    {cutError ? (
                      <SubmitError
                        error={cutError}
                        code={cutCode ?? undefined}
                        onFixHackatime={() => setDialog("edit")}
                        onEditProject={() => setDialog("edit")}
                      />
                    ) : null}
                  </div>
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
              ) : (
                <div className={modern ? "mt-5" : ""}>
                  <div className="jrnl-split">
                    <section
                      className="jrnl-sheet"
                      aria-label="Previous journals"
                    >
                      <div className="jrnl-meta">
                        <span className="jrnl-meta-label">
                          {project.journalEntries.length}{" "}
                          {project.journalEntries.length === 1
                            ? "entry"
                            : "entries"}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDialog(null)}
                          className="jrnl-tab"
                          aria-label="Close"
                        >
                          close ×
                        </button>
                      </div>
                      {project.journalEntries.length > 0 ? (
                        <ul role="list">
                          {project.journalEntries.map((entry) => {
                            const { title } = displayLogTitle(entry.title);
                            const iso =
                              entry.entryDate.length <= 10
                                ? `${entry.entryDate}T12:00:00Z`
                                : entry.entryDate;
                            const { text, truncated } = previewLog(
                              entry.content,
                              24,
                            );
                            return (
                              <li
                                key={entry.id}
                                className="border-b border-govuk-grey-4 px-4 py-3 last:border-0"
                              >
                                <p className="jrnl-meta-label">
                                  {logDateLabel(iso)}
                                </p>
                                <p className="mt-1 break-words font-inconsolata text-base font-bold text-govuk-black">
                                  {title}
                                </p>
                                <p className="mt-1 break-words font-inconsolata text-[0.9375rem] leading-[1.75] text-govuk-black">
                                  {text}
                                  {truncated && "…"}
                                </p>
                                <JournalPastImages
                                  content={entry.content}
                                  imageUrls={entry.imageUrls}
                                />
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="jrnl-empty">No journal entries yet.</p>
                      )}
                    </section>
                    <section className="jrnl-sheet" aria-label="Journal writer">
                      {project.journalClosed ? (
                        <p className="jrnl-empty">
                          This project was approved, so its build log is closed.
                          The entries above are the final record.
                        </p>
                      ) : (
                        <LogComposer
                          projectId={project.id}
                          tall
                          onSuccess={() => setDialog(null)}
                        />
                      )}
                    </section>
                  </div>
                </div>
              )}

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
                          `Delete "${project.title}"? This also deletes its ${project.journalEntries.length} journal ${project.journalEntries.length === 1 ? "entry" : "entries"}.`,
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
