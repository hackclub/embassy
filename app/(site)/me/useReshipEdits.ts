"use client";

import { useEffect, useRef, useState } from "react";
import {
  browserStore,
  clearReshipDraft,
  readReshipDraft,
  saveReshipDraft,
  type ReshipDraft,
} from "./reshipDraft";

export type ReshipDefaults = {
  hackatimeProjects: string[];
  lockedProjects: string[];
  demoUrl: string | null;
  thumbnailUrl: string | null;
};

const noDefaults: ReshipDefaults = {
  hackatimeProjects: [],
  lockedProjects: [],
  demoUrl: null,
  thumbnailUrl: null,
};

const noEdits: ReshipDraft = {
  hackatimeProjects: null,
  demoUrl: null,
  thumbnailUrl: null,
};

// an approved project only changes together with its next ship, so until then
// the edits are kept in this browser
export function useReshipEdits(projectId: string, defaults: ReshipDefaults | null) {
  const start = defaults ?? noDefaults;
  const [edits, setEdits] = useState<ReshipDraft>(noEdits);
  const defaultsRef = useRef(defaults);
  const demoUrl = edits.demoUrl ?? start.demoUrl ?? "";
  const thumbnailUrl = edits.thumbnailUrl ?? start.thumbnailUrl;

  useEffect(() => {
    if (!defaultsRef.current) return;
    const kept = readReshipDraft(browserStore(), projectId, defaultsRef.current);
    if (kept) setEdits(kept);
  }, [projectId]);

  function change(part: Partial<ReshipDraft>) {
    const next = { ...edits, ...part };
    setEdits(next);
    if (defaults) saveReshipDraft(browserStore(), projectId, defaults, next);
  }

  function addTo(formData: FormData) {
    if (!defaults) return;
    if (demoUrl.trim()) formData.set("demoUrl", demoUrl.trim());
    if (thumbnailUrl) formData.set("thumbnailUrl", thumbnailUrl);
    // left out unless touched, so a stale tab never unlinks a newer project
    if (!edits.hackatimeProjects) return;
    formData.set("hackatimeProjectsReady", "1");
    for (const name of edits.hackatimeProjects) formData.append("hackatimeProject", name);
  }

  function clear() {
    setEdits(noEdits);
    clearReshipDraft(browserStore(), projectId);
  }

  return {
    hackatimeProjects: edits.hackatimeProjects ?? start.hackatimeProjects,
    lockedProjects: start.lockedProjects,
    setHackatimeProjects: (names: string[]) => change({ hackatimeProjects: names }),
    demoUrl,
    setDemoUrl: (url: string) => change({ demoUrl: url }),
    thumbnailUrl,
    setThumbnailUrl: (url: string | null) => change({ thumbnailUrl: url }),
    addTo,
    clear,
  };
}
