"use client";

export interface JournalDraft {
  title?: string;
  content?: string;
}

const DRAFT_KEY_PREFIX = "embassy:journal-draft-v1:";
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const asText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;

function draftKey(projectId: string): string {
  return `${DRAFT_KEY_PREFIX}${projectId}`;
}

export function saveJournalDraft(
  projectId: string,
  draft: JournalDraft,
): void {
  try {
    window.localStorage.setItem(
      draftKey(projectId),
      JSON.stringify({ ...draft, at: Date.now() }),
    );
  } catch {
  }
}

export function readJournalDraft(projectId: string): JournalDraft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(projectId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (
      typeof parsed.at !== "number" ||
      Date.now() - parsed.at > DRAFT_MAX_AGE_MS
    ) {
      window.localStorage.removeItem(draftKey(projectId));
      return null;
    }
    return {
      title: asText(parsed.title),
      content: asText(parsed.content),
    };
  } catch {
    return null;
  }
}

export function clearJournalDraft(projectId: string): void {
  try {
    window.localStorage.removeItem(draftKey(projectId));
  } catch {
  }
}