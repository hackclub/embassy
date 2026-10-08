"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ProjectForm from "./ProjectForm";
import ProjectCardPreview from "./ProjectCardPreview";
import {
  clearProjectDraft,
  readProjectDraft,
  type ProjectDraft,
} from "./projectDraft";
import type { MeFormState } from "@/app/actions/me";

/**
 * The ship-a-project experience as a plain inline section of the /me page —
 * no modal, no portal, no overlay. The page renders it when `?ship=1` (or
 * after a Hackatime link returns), and closing just drops the param.
 */
export default function ShipProjectPanel() {
  const router = useRouter();
  const params = useSearchParams();
  const [restored] = useState<ProjectDraft | null>(() => readProjectDraft());
  const [draft, setDraft] = useState<ProjectDraft>(restored ?? {});

  function stripParams(): string {
    const next = new URLSearchParams(params.toString());
    next.delete("ship");
    next.delete("hackatime");
    const qs = next.toString();
    return `/me${qs ? `?${qs}` : ""}`;
  }

  const close = () => router.replace(stripParams(), { scroll: false });

  const handleSuccess = (state?: MeFormState) => {
    clearProjectDraft();
    const id = state?.savedId;
    router.replace(id ? `/me?created=${encodeURIComponent(id)}` : "/me", { scroll: false });
  };

  return (
    <section className="ship-panel" aria-label="Create a project">
      <div className="ship-panel__bar">
        <h2 className="ship-panel__title">Create project</h2>
        <button
          type="button"
          className="ship-panel__close"
          onClick={close}
          aria-label="Close"
        >
          ×
        </button>
      </div>
      <div className="gl-ship-split">
        <div className="gl-ship-form">
          <ProjectForm
            modern
            mode="create"
            defaultValues={restored ?? undefined}
            onSuccess={handleSuccess}
            onDraftChange={setDraft}
          />
        </div>
        <div className="gl-ship-preview">
          <ProjectCardPreview draft={draft} />
        </div>
      </div>
    </section>
  );
}
