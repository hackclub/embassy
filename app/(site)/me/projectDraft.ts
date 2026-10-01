"use client";

/**
 * The New Project draft: typed-but-unsaved form input, stashed in localStorage
 * before the Hackatime OAuth round-trip (a full navigation that would otherwise
 * wipe the open dialog). NewProjectButton restores it when the user lands back
 * on /me?hackatime=linked and drops it afterwards, so a refresh never reopens
 * the dialog on its own.
 */

export interface ProjectDraft {
  title?: string;
  description?: string;
  githubUrl?: string;
  demoUrl?: string;
  hackatimeProjects?: string[];
  aiDeclaration?: string;
  thumbnailUrl?: string | null;
}

const DRAFT_KEY = "embassy:new-project-draft-v1";
// A draft is only ever restored right after the OAuth return. Anything older
// than this is abandoned (the user gave up mid-flow), so it must never pop
// the dialog open on some unrelated future visit.
const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_PROJECTS = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const asText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;

export function saveProjectDraft(draft: ProjectDraft): void {
  try {
    const projects = Array.isArray(draft.hackatimeProjects)
      ? [...new Set(draft.hackatimeProjects.filter(Boolean))].slice(0, MAX_PROJECTS)
      : undefined;
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        ...draft,
        hackatimeProjects: projects,
        at: Date.now(),
      }),
    );
  } catch {
    // Storage full or blocked (private mode): linking still works, the form
    // just comes back empty. Never break the OAuth trip over a draft.
  }
}

/** Returns the draft when it is fresh, otherwise null (stale drafts are dropped). */
export function readProjectDraft(): ProjectDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (
      typeof parsed.at !== "number" ||
      Date.now() - parsed.at > DRAFT_MAX_AGE_MS
    ) {
      window.localStorage.removeItem(DRAFT_KEY);
      return null;
    }
    const draft: ProjectDraft = {
      title: asText(parsed.title),
      description: asText(parsed.description),
      githubUrl: asText(parsed.githubUrl),
      demoUrl: asText(parsed.demoUrl),
      aiDeclaration: asText(parsed.aiDeclaration),
      thumbnailUrl:
        typeof parsed.thumbnailUrl === "string" && parsed.thumbnailUrl
          ? parsed.thumbnailUrl
          : null,
    };
    if (Array.isArray(parsed.hackatimeProjects)) {
      const projects = [
        ...new Set(
          parsed.hackatimeProjects.filter(
            (p): p is string => typeof p === "string" && Boolean(p),
          ),
        ),
      ].slice(0, MAX_PROJECTS);
      if (projects.length > 0) draft.hackatimeProjects = projects;
    }
    return draft;
  } catch {
    return null;
  }
}

export function clearProjectDraft(): void {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Already gone or storage blocked — nothing to do.
  }
}
