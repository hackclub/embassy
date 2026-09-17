"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import { useBodyScrollLock } from "./useBodyScrollLock";
import PixelButton from "./skin/PixelButton";

export default function NewProjectButton({
  variant = "pill",
}: {
  variant?: "pill" | "tile";
}) {
  const [open, setOpen] = useState(false);
  useBodyScrollLock(open);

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
            onClick={() => setOpen(false)}
            role="presentation"
          >
            <div
              className="gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket"
              role="dialog"
              aria-modal="true"
              aria-label="New project"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="project-ticket-meta">
                <span className="project-ticket-reference">New project</span>
              </div>
              <div className="gl-head">
                <h2 className="gl-title">New project</h2>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="gl-close"
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
              <div className="mt-5">
                <ProjectForm modern onSuccess={() => setOpen(false)} />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
