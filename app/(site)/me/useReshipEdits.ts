"use client";

import { useState } from "react";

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

// an approved project only changes together with its next ship
export function useReshipEdits(defaults: ReshipDefaults | null) {
  const start = defaults ?? noDefaults;
  const [pickedProjects, setHackatimeProjects] = useState<string[] | null>(null);
  const [typedDemoUrl, setDemoUrl] = useState<string | null>(null);
  const [newThumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const demoUrl = typedDemoUrl ?? start.demoUrl ?? "";
  const thumbnailUrl = newThumbnailUrl ?? start.thumbnailUrl;

  function addTo(formData: FormData) {
    if (!defaults) return;
    if (demoUrl.trim()) formData.set("demoUrl", demoUrl.trim());
    if (thumbnailUrl) formData.set("thumbnailUrl", thumbnailUrl);
    // left out unless touched, so a stale tab never unlinks a newer project
    if (!pickedProjects) return;
    formData.set("hackatimeProjectsReady", "1");
    for (const name of pickedProjects) formData.append("hackatimeProject", name);
  }

  function clear() {
    setHackatimeProjects(null);
    setDemoUrl(null);
    setThumbnailUrl(null);
  }

  return {
    hackatimeProjects: pickedProjects ?? start.hackatimeProjects,
    lockedProjects: start.lockedProjects,
    setHackatimeProjects,
    demoUrl,
    setDemoUrl,
    thumbnailUrl,
    setThumbnailUrl,
    addTo,
    clear,
  };
}
