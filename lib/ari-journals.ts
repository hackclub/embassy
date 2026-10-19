import type { AriJournalInput } from "@hackclub/ari";

export const ARI_JOURNAL_LIMIT = 200;

export const ARI_JOURNAL_MAX_TEXT = 10_000;

const TRUNCATION_MARKER = "\n\n[truncated]";

export type AriJournalSource = {
  id: string;
  userId: string;
  projectId: string | null;
  title: string;
  content: string;
  entryDate: Date;
  // Accepted but ignored: journal text is sent as evidence only, always with
  // minutes: 0, so the authoritative Hackatime total reaches Ari exactly once
  // via maker.program_hours + hackatime_projects. Kept so callers don't have
  // to reshape their rows.
  capturedSeconds?: number | null;
};

export type AriJournalScope = {
  projectId: string;
  userId: string;
};

export type AriJournalSkipReason =
  | "other_project"
  | "other_user"
  | "bad_date"
  | "blank_text"
  | "over_limit";

export type AriJournalsResult = {
  journals: AriJournalInput[];
  skipped: Record<AriJournalSkipReason, number>;
  considered: number;
};

function inScope(entry: AriJournalSource, scope: AriJournalScope): AriJournalSkipReason | null {
  if (entry.projectId !== scope.projectId) return "other_project";
  if (entry.userId !== scope.userId) return "other_user";
  return null;
}

// Journals are evidence, not time claims: every entry goes out with minutes: 0
// (Ari's SDK rejects a journal with no duration at all) while the real total
// travels once via maker.program_hours + hackatime_projects. Sending journal
// slices of the same Hackatime total made Ari add total + slices together.
function entryText(title: unknown, content: unknown): string | null {
  const clean = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
  const parts = [clean(title), clean(content)].filter((part) => part !== "");
  if (parts.length === 0) return null;
  return parts.join("\n\n");
}

function clipText(value: string): string {
  if (value.length <= ARI_JOURNAL_MAX_TEXT) return value;
  let head = value.slice(0, ARI_JOURNAL_MAX_TEXT - TRUNCATION_MARKER.length);
  const trailing = head.charCodeAt(head.length - 1);
  if (trailing >= 0xd800 && trailing <= 0xdbff) head = head.slice(0, -1);
  return `${head.replace(/\s+$/, "")}${TRUNCATION_MARKER}`;
}

function mostRecent<T extends { id: string; entryDate: Date }>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => {
    const delta = b.entryDate.getTime() - a.entryDate.getTime();
    if (delta !== 0 && Number.isFinite(delta)) return delta;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
}

function emptySkipped(): Record<AriJournalSkipReason, number> {
  return {
    other_project: 0,
    other_user: 0,
    bad_date: 0,
    blank_text: 0,
    over_limit: 0,
  };
}

export function buildAriJournals(
  entries: readonly AriJournalSource[] | null | undefined,
  scope: AriJournalScope,
): AriJournalsResult {
  const skipped = emptySkipped();
  if (!entries || entries.length === 0) {
    return { journals: [], skipped, considered: 0 };
  }

  const candidates: AriJournalSource[] = [];
  for (const entry of entries) {
    const reason = inScope(entry, scope);
    if (reason) {
      skipped[reason] += 1;
      continue;
    }
    candidates.push(entry);
  }

  const kept: AriJournalInput[] = [];
  for (const entry of mostRecent(candidates)) {
    if (kept.length >= ARI_JOURNAL_LIMIT) {
      skipped.over_limit += 1;
      continue;
    }

    const at = entry.entryDate instanceof Date ? entry.entryDate : new Date(entry.entryDate);
    if (Number.isNaN(at.getTime())) {
      skipped.bad_date += 1;
      continue;
    }

    const text = entryText(entry.title, entry.content);
    if (text === null) {
      skipped.blank_text += 1;
      continue;
    }

    kept.push({
      at,
      minutes: 0,
      text: clipText(text),
      markdown: clipText(text),
    });
  }

  kept.sort((a, b) => {
    const left = a.at instanceof Date ? a.at.getTime() : new Date(a.at).getTime();
    const right = b.at instanceof Date ? b.at.getTime() : new Date(b.at).getTime();
    return left - right;
  });

  return { journals: kept, skipped, considered: candidates.length };
}

export function skippedTotal(skipped: Record<AriJournalSkipReason, number>): number {
  return Object.values(skipped).reduce((sum, n) => sum + n, 0);
}

export function skippedSummary(
  result: Pick<AriJournalsResult, "skipped" | "considered">,
): string | null {
  const total = skippedTotal(result.skipped);
  if (total === 0) return null;
  const parts = (Object.keys(result.skipped) as AriJournalSkipReason[])
    .filter((reason) => result.skipped[reason] > 0)
    .map((reason) => `${reason}=${result.skipped[reason]}`);
  return `sent ${result.considered - total} of ${result.considered} journal entries; omitted ${parts.join(", ")}`;
}
