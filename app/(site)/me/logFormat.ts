/**
 * Shared formatting for build-log entries, used by the journal page and the
 * per-project log dialog so both speak the exact same language.
 */

const dateLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** "15 September 2026" */
export function logDateLabel(iso: string): string {
  return dateLabel.format(new Date(iso));
}

/** Compact relative age: now → 42m → 5h → 3d → 2w → 4mo. */
export function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  return `${Math.floor(days / 30)}mo`;
}

/** 1234 → 1.2k */
export function fmtCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
}

/**
 * Recognize auto-stamped titles ("Devlog", "Devlog 14 Sep 2026", and the
 * legacy dashed/dotted variants) so the UI can render a quiet "Devlog" label
 * instead of echoing the generated date back at the reader. Hand-written
 * titles pass through untouched.
 */
export function displayLogTitle(title: string): { title: string; auto: boolean } {
  const t = title.trim();
  if (/^Devlog(\s*[·—–‒-]?\s*\d{1,2}\s*[A-Za-z]{3,9}\.?\s*\d{4})?$/i.test(t)) {
    return { title: "Devlog", auto: true };
  }
  return { title: t, auto: false };
}

/** Normalizes legacy em-dash stamps for the edit form's title input. */
export function cleanLogTitle(title: string): string {
  return title.replace(/^Devlog\s*[—–‒]\s*/i, "Devlog ");
}

/**
 * Plain-text preview of an entry: markdown punctuation stripped, first `n`
 * words; `truncated` says whether there is more to read.
 */
export function previewLog(
  content: string,
  n = 30,
): { text: string; truncated: boolean } {
  const plain = content
    .replace(/[#*_>`~[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = plain.split(" ");
  if (words.length <= n) return { text: plain, truncated: false };
  return { text: words.slice(0, n).join(" "), truncated: true };
}
