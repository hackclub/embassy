"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import TicketDialog from "./TicketDialog";
import { useBodyScrollLock } from "./useBodyScrollLock";
import PixelButton from "./skin/PixelButton";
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
  // Draft restored from the Hackatime OAuth return trip (see projectDraft.ts).
  // Cleared on any close so a manually reopened dialog starts empty.
  const [restored, setRestored] = useState<ProjectDraft | null>(null);

  useEffect(() => {
    // requestAnimationFrame (same pattern as app/Scramble.tsx): read storage
    // and settle state after first paint, keeping set-state-in-effect happy.
    const raf = requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      if (!params.has("hackatime")) return;
      const status = params.get("hackatime");
      const draft = readProjectDraft();
      // Strip the status param so a refresh never reopens the dialog; the
      // server-rendered status banner already painted and is unaffected.
      params.delete("hackatime");
      const qs = params.toString();
      window.history.replaceState(
        null,
        "",
        window.location.pathname + (qs ? `?${qs}` : ""),
      );
      // Only a fresh draft on a successful link reopens the dialog. Other
      // statuses (denied, unconfigured, …) leave storage alone so retrying
      // the link still restores; readProjectDraft expires stale drafts.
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
          className="pix-card pix-card--dashed hover:border-pix-ink/60 flex flex-col items-center justify-center gap-2.5 p-4 text-center sm:min-h-[210px]"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-12 w-12 items-center justify-center bg-pix-yellow text-3xl font-black leading-none text-pix-void"
          >
            +
          </span>
          <span className="font-inconsolata text-sm font-bold uppercase tracking-[0.12em] text-pix-ink">
            new project
          </span>
          <span className="font-inconsolata text-[0.65rem] uppercase tracking-[0.08em] text-pix-ink/45">
            link a repo · import from hackatime
          </span>
        </button>
      ) : (
        <PixelButton size="lg" cols={10} onClick={() => setOpen(true)}>
          + new project
        </PixelButton>
      )}

      {open &&
        createPortal(
          <div
            className="game-popup-backdrop"
            onClick={close}
            role="presentation"
          >
            {/* Shared shell — the same receipt submit and the reviewer's note use. */}
            <TicketDialog
              variant="project"
              title="New project"
              label="New project"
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
