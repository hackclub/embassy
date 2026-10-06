"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import TicketDialog from "./TicketDialog";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { Button } from "@/components/ui/button";
import {
  clearProjectDraft,
  readProjectDraft,
  type ProjectDraft,
} from "./projectDraft";

export default function NewProjectButton({
  variant = "pill",
}: {
  variant?: "pill" | "tile";
}) {
  const [open, setOpen] = useState(false);
  useBodyScrollLock(open);
  const [restored, setRestored] = useState<ProjectDraft | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      if (!params.has("hackatime")) return;
      const status = params.get("hackatime");
      const draft = readProjectDraft();
      params.delete("hackatime");
      const qs = params.toString();
      window.history.replaceState(
        null,
        "",
        window.location.pathname + (qs ? `?${qs}` : ""),
      );
      if (status === "linked" && draft) {
        clearProjectDraft();
        setRestored(draft);
        setOpen(true);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const close = () => {
    setRestored(null);
    setOpen(false);
  };

  return (
    <>
      {variant === "tile" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="flex min-h-[210px] flex-col items-center justify-center gap-2.5 border border-govuk-grey-2 bg-white p-4 text-center hover:bg-govuk-grey-1"
        >
          <span
            aria-hidden="true"
            className="inline-flex size-12 items-center justify-center bg-govuk-green text-3xl font-black leading-none text-govuk-white"
          >
            +
          </span>
          <span className="font-inconsolata text-sm font-bold uppercase tracking-[0.12em] text-govuk-black">
            ship a project
          </span>
          <span className="font-inconsolata text-[0.65rem] uppercase tracking-[0.08em] text-govuk-grey-4">
            link a repo · import from hackatime
          </span>
        </button>
      ) : (
        <Button
          size="lg"
          onClick={() => setOpen(true)}
          className="rounded-none bg-govuk-green text-govuk-white hover:bg-govuk-green-dark"
        >
          + ship a project
        </Button>
      )}

      {open &&
        createPortal(
          <div
            className="game-popup-backdrop"
            onClick={close}
            role="presentation"
          >
            <TicketDialog
              variant="project"
              title="Ship a project"
              label="Ship a project"
              onClose={close}
            >
              <div className="mt-5">
                <ProjectForm
                  modern
                  defaultValues={restored ?? undefined}
                  onSuccess={close}
                />
              </div>
            </TicketDialog>
          </div>,
          document.body,
        )}
    </>
  );
}
