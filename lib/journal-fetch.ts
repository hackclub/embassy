import { fetchPinnedUrl, type FetchLike } from "@/lib/avatar";
import { journalHasContent, journalRawUrl, journalUrlHint } from "@/lib/journal-url";

const journalMaxBytes = 1_000_000;

export type JournalFetchResult = { ok: true; markdown: string } | { ok: false; error: string };

export async function fetchJournal(
  journalUrl: string,
  deps?: { fetchImpl?: FetchLike },
): Promise<JournalFetchResult> {
  const rawUrl = journalRawUrl(journalUrl);
  if (!rawUrl) return { ok: false, error: journalUrlHint };
  let response: Response | null;
  try {
    response = await fetchPinnedUrl(rawUrl, {
      headers: { "user-agent": "embassy-journal-fetch" },
      timeoutMs: 8000,
      fetchImpl: deps?.fetchImpl,
    });
  } catch {
    response = null;
  }
  return readJournalResponse(response);
}

export async function readJournalResponse(response: Response | null): Promise<JournalFetchResult> {
  if (!response) {
    return { ok: false, error: "We couldn't reach GitHub to read your journal. Try again." };
  }
  if (response.status === 404 || response.status === 401 || response.status === 403) {
    return {
      ok: false,
      error:
        "We couldn't open your journal.md. Check the link points at the file and that the repo is public.",
    };
  }
  if (!response.ok) {
    return { ok: false, error: "GitHub didn't return your journal. Try again in a moment." };
  }
  // the fetch timeout also aborts a slow body, which rejects here rather than in fetch
  let markdown: string;
  try {
    markdown = await response.text();
  } catch {
    return { ok: false, error: "We couldn't reach GitHub to read your journal. Try again." };
  }
  if (markdown.length > journalMaxBytes) {
    return { ok: false, error: "Your journal.md is too large to read. Keep it under 1 MB." };
  }
  if (!journalHasContent(markdown)) {
    return {
      ok: false,
      error:
        "Your journal.md is empty. Write up your build sessions (what you did and how long it took) before submitting.",
    };
  }
  return { ok: true, markdown };
}
