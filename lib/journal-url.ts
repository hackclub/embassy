export const journalUrlHint =
  "Link the journal.md in your GitHub repo, e.g. https://github.com/you/project/blob/main/journal.md";

export function isGithubJournalUrl(raw: string | null | undefined): boolean {
  return journalRawUrl(raw) !== null;
}

// blob pages are html; the raw host serves the file itself
export function journalRawUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (!url.pathname.toLowerCase().endsWith(".md")) return null;
  const host = url.hostname.toLowerCase();
  if (host === "raw.githubusercontent.com") return `${url.origin}${url.pathname}`;
  if (host !== "github.com") return null;
  const [owner, repo, kind, ...rest] = url.pathname.replace(/^\/+/, "").split("/");
  if (!owner || !repo || (kind !== "blob" && kind !== "raw") || rest.length < 2) return null;
  return `https://raw.githubusercontent.com/${owner}/${repo}/${rest.join("/")}`;
}

export function journalHasContent(markdown: string): boolean {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .some((line) => {
      const trimmed = line.trim();
      return trimmed !== "" && !trimmed.startsWith("#");
    });
}
