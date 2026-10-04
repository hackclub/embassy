// Pure JournalEntry -> Ari journal mapping. Split out of lib/ari.ts so the
// rules that decide what a reviewer is shown can be tested without a database,
// a signing secret, or a network call. Nothing in here imports Prisma.
//
// Every rule below is a *refusal* rule, not a repair rule (R1, R2: a submitted
// but invalid record is our liability, and the reviewer is the only person who
// can legitimately decide what a block of work was worth). Where we cannot
// honestly describe an entry we leave it out and say how many we left out,
// rather than sending a number that reads as true and is not.
//
// Source of every limit: @hackclub/ari docs/api.md + dist/validation.js.
// Re-check those before changing a constant here.

import type { AriJournalInput } from "@hackclub/ari";

/** Ari rejects the whole ship above this (validation.js: journals must contain at most 200 entries). */
export const ARI_JOURNAL_LIMIT = 200;

/** `minutes` must be 0-1440 inclusive. Above that the SDK throws before the request is sent. */
export const ARI_JOURNAL_MAX_MINUTES = 1440;

/** `text` must be 1-10000 characters. */
export const ARI_JOURNAL_MAX_TEXT = 10_000;

/** Truncation marker, sized so `head + marker` is never longer than the cap. */
const TRUNCATION_MARKER = "\n\n[truncated]";

/**
 * The subset of `JournalEntry` this mapping needs. Structural rather than a
 * Prisma type so the module stays pure and the tests need no generated client.
 */
export type AriJournalSource = {
  id: string;
  userId: string;
  projectId: string | null;
  title: string;
  content: string;
  entryDate: Date;
  /**
   * Seconds of Hackatime time this entry claimed: the delta between the
   * project's tracked total and the sum of earlier claims on that project.
   *
   * Null means no measurement was possible (legacy entry, unlinked Hackatime,
   * or a failed read). It never means "zero minutes of work" -- see
   * `unmeasured` below.
   */
  capturedSeconds: number | null;
};

/** Whose entries belong on this ship. Both halves are checked; see `scope`. */
export type AriJournalScope = {
  projectId: string;
  userId: string;
};

export type AriJournalSkipReason =
  /** Belongs to another project. */
  | "other_project"
  /** On this project, but written by somebody else. */
  | "other_user"
  /** capturedSeconds was null, negative, or not a finite number. */
  | "unmeasured"
  /** entryDate was not a usable Date. */
  | "bad_date"
  /** Rounded to more than 1440 minutes. */
  | "over_24h"
  /** Title and body were both blank; `text` is required and must be non-blank. */
  | "blank_text"
  /** Beyond the 200 most recent. */
  | "over_limit";

export type AriJournalsResult = {
  /** Ready for `ships.create`. Chronological, oldest first. */
  journals: AriJournalInput[];
  /** Why each entry we considered did not make it. Always present, often all zero. */
  skipped: Record<AriJournalSkipReason, number>;
  /** Entries this project owns, before any rule was applied. */
  considered: number;
};

/**
 * Which entries belong to this ship.
 *
 * Both halves are load-bearing. The Prisma relation already scopes by
 * `projectId`, but `JournalEntry.userId` is a separate column with no database
 * constraint tying it to `Project.userId` -- only `saveJournalWithTime` enforces
 * it at write time. Checking both here means a row that got in by any other
 * route cannot put a stranger's words on a maker's ship.
 */
function inScope(entry: AriJournalSource, scope: AriJournalScope): AriJournalSkipReason | null {
  if (entry.projectId !== scope.projectId) return "other_project";
  if (entry.userId !== scope.userId) return "other_user";
  return null;
}

/**
 * A usable measured duration, or null when there is not one.
 *
 * `null` capturedSeconds is the load-bearing case. It means Hackatime could not
 * be read for that entry, which is not the same statement as "the maker did
 * nothing". Ari requires a duration on every journal entry, so the only way to
 * send such a write-up would be to invent `minutes: 0` -- and a reviewer reads
 * `0 minutes` as "this entry claims no work", which is a claim we cannot make on
 * the maker's behalf. So these entries are left out and counted as `unmeasured`.
 * Nothing is lost in hours: the tracked total still reaches Ari through
 * `hackatime_projects`, which is the authoritative source for the same time.
 */
function measuredMinutes(capturedSeconds: number | null): number | null {
  if (typeof capturedSeconds !== "number" || !Number.isFinite(capturedSeconds)) return null;
  // `saveJournalWithTime` floors the Hackatime total and clamps at zero, so a
  // negative cannot be produced. Refuse it anyway rather than send a negative
  // duration the SDK would reject.
  if (capturedSeconds < 0) return null;
  return Math.round(capturedSeconds / 60);
}

/**
 * Title plus body, which is what a reviewer actually reads.
 *
 * A journal with a title and no body is still sendable: the title is real
 * reviewer context and it is often the only prose there is. An entry with
 * neither is dropped rather than sent as an empty string, which is a 422 on
 * `journals.text` for the whole ship.
 */
function entryText(title: unknown, content: unknown): string | null {
  const clean = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
  const parts = [clean(title), clean(content)].filter((part) => part !== "");
  if (parts.length === 0) return null;
  return parts.join("\n\n");
}

/**
 * Hard-cap the text, leaving a visible marker so a truncated entry is not read
 * as a complete one. Ari 422s above 10000 characters.
 */
function clipText(value: string): string {
  if (value.length <= ARI_JOURNAL_MAX_TEXT) return value;
  let head = value.slice(0, ARI_JOURNAL_MAX_TEXT - TRUNCATION_MARKER.length);
  // `slice` can land between the halves of a surrogate pair; drop the orphan.
  const trailing = head.charCodeAt(head.length - 1);
  if (trailing >= 0xd800 && trailing <= 0xdbff) head = head.slice(0, -1);
  return `${head.replace(/\s+$/, "")}${TRUNCATION_MARKER}`;
}

/**
 * The 200 most recent entries, newest first.
 *
 * Recency, not age and not size. Oldest-first would show a reviewer a maker's
 * day-one notes and hide the state of the project that actually shipped.
 * Ordering by `capturedSeconds` descending was the other candidate and it is the
 * wrong one: it selects by hours claimed, so the entries on display would be
 * the ones that move the money, and the set would change as Hackatime totals
 * move. `id` breaks ties so the cut is deterministic across retries of the same
 * ship -- a reviewer who reopens an update should see the same 200.
 */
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
    unmeasured: 0,
    bad_date: 0,
    over_24h: 0,
    blank_text: 0,
    over_limit: 0,
  };
}

/**
 * Build the `journals` array for one ship.
 *
 * `minutes` is always sent and `hours` never is. The SDK types them as a
 * discriminated union, so exactly one may be present; minutes is the unit
 * Hackatime is stored in and needs no conversion that could round twice.
 */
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
      // Counted as we go rather than computed, so the number says exactly how
      // many entries the cap discarded.
      skipped.over_limit += 1;
      continue;
    }

    const minutes = measuredMinutes(entry.capturedSeconds);
    if (minutes === null) {
      skipped.unmeasured += 1;
      continue;
    }

    // A single entry claiming more than 24 hours is not a plausible day of
    // work, it is a Hackatime total that jumped between two saves -- which
    // happens whenever a maker journals less often than they code. Clamping it
    // to 1440 would turn that bug into a confident wrong number a reviewer has
    // to catch; there is no honest way to split it here. Dropped and counted.
    if (minutes > ARI_JOURNAL_MAX_MINUTES) {
      skipped.over_24h += 1;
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

    // `content` is authored as markdown and rendered with remark-gfm in the app,
    // so it is sent as `markdown` as well. `text` is the guaranteed non-blank
    // fallback Ari falls back to. The title rides in both so a markdown
    // rendering cannot lose it.
    kept.push({
      at,
      minutes,
      text: clipText(text),
      markdown: clipText(text),
    });
  }

  // Chronological for the reviewer: a build log reads forwards.
  kept.sort((a, b) => {
    const left = a.at instanceof Date ? a.at.getTime() : new Date(a.at).getTime();
    const right = b.at instanceof Date ? b.at.getTime() : new Date(b.at).getTime();
    return left - right;
  });

  return { journals: kept, skipped, considered: candidates.length };
}

/** Total entries left out, for the summary that goes into `meta`. */
export function skippedTotal(skipped: Record<AriJournalSkipReason, number>): number {
  return Object.values(skipped).reduce((sum, n) => sum + n, 0);
}

/**
 * A compact, reviewer-legible breakdown of what was left out.
 *
 * R10 is the reason this exists. A silent drop is indistinguishable from "the
 * maker never wrote anything", and a reviewer who cannot see the gap cannot act
 * on it. Two flat meta values beat generated prose here: precise, and they do
 * not pretend to be a sentence Ari did not write.
 */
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