"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import HcaDetailsPrompt from "./HcaDetailsPrompt";
import TicketDialog from "./TicketDialog";
import ZineRateHint from "./ZineRateHint";
import SubmitProjectForm, {
  emptyShipFields,
  type ShipFields,
} from "./SubmitProjectForm";
import { useBodyScrollLock } from "./useBodyScrollLock";
import {
  submitProjectAction,
  type SubmitFormState,
} from "@/app/actions/submissions";
import {
  formatTrackedHours,
  SubmitReceipt,
  type ProjectCardData,
} from "./ProjectCard";

const offlineError = "Couldn't submit. Check your connection and try again.";

export function useShipProject(project: ProjectCardData) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [fields, setFields] = useState<ShipFields>(emptyShipFields);

  function reset() {
    setError(null);
    setErrorCode(null);
  }

  async function submit(): Promise<SubmitFormState> {
    setPending(true);
    reset();
    setOk(null);
    try {
      const formData = new FormData();
      formData.set("projectId", project.id);
      const textFields = {
        noteForReviewer: fields.note,
        description: fields.description,
        githubUrl: fields.githubUrl,
        demoUrl: fields.demoUrl,
        journalUrl: fields.journalUrl,
        journalHours: fields.journalHours,
        aiDeclaration: fields.aiDeclaration,
      };
      for (const [name, value] of Object.entries(textFields)) {
        const trimmed = value.trim();
        if (trimmed) formData.set(name, trimmed);
      }
      const thumbnail = fields.thumbnails[0];
      if (thumbnail) formData.set("thumbnailUrl", thumbnail);
      const result = await submitProjectAction(undefined, formData);
      if (result?.error) {
        setError(result.error);
        setErrorCode(result.code ?? null);
      } else if (result?.ok) {
        setOk(result.ok);
        setFields((current) => ({ ...current, note: "" }));
      }
      return result;
    } catch {
      setError(offlineError);
      return { error: offlineError };
    } finally {
      setPending(false);
    }
  }

  return {
    pending,
    error,
    errorCode,
    ok,
    fields,
    setFields,
    reset,
    submit,
    spoken: [error, ok].filter(Boolean).join(" "),
  };
}

export type ShipState = ReturnType<typeof useShipProject>;

export default function ShipDialog({
  project,
  ship,
  missingHcaDetails = false,
  open,
  onClose,
  onEditProject,
}: {
  project: ProjectCardData;
  ship: ShipState;
  missingHcaDetails?: boolean;
  open: boolean;
  onClose: () => void;
  onEditProject: () => void;
}) {
  useBodyScrollLock(open);
  if (!open) return null;

  return createPortal(
    <div className="game-popup-backdrop" onClick={onClose} role="presentation">
      <TicketDialog
        variant="project"
        title={
          <>
            <span className="submit-caption">{project.title}</span>
            Submit for review
          </>
        }
        className="gl-modal--submit"
        label={`Submit ${project.title}`}
        onClose={onClose}
      >
        {ship.ok ? (
          <div className="gl-form">
            <SubmitReceipt ok={ship.ok} />
            <div className="gl-footer">
              <button
                type="button"
                className="gl-btn-primary"
                onClick={onClose}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            {missingHcaDetails && (
              <HcaDetailsPrompt redirectTo={`/me/projects/${project.id}`}>
                Approved ships need your address and birthday from Hack Club
                Auth. Fetch them before you ship, or ship now and add them
                later.
              </HcaDetailsPrompt>
            )}
            <ZineRateHint hasZine={Boolean(project.zineUrl)} approved={false} zineBonus={false} />
            <SubmitProjectForm
              project={project}
              trackedHours={formatTrackedHours(project.hackatimeHours) ?? "0h"}
              fields={ship.fields}
              onFieldsChange={(patch) =>
                ship.setFields((current) => ({ ...current, ...patch }))
              }
              pending={ship.pending}
              disabled={project.submissionStatus === "FRAUD_REVIEW"}
              error={ship.error}
              errorCode={ship.errorCode}
              onSubmit={async () => {
                await ship.submit();
              }}
              onEditProject={onEditProject}
            />
          </>
        )}
      </TicketDialog>
    </div>,
    document.body,
  );
}
