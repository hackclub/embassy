export type RepoKey = { repo: string; subPath: string | null };

const browseSegments = new Set(["tree", "blob"]);

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// extra path segments never make a second repo; a folder counts only after tree|blob/<branch>
export function repoKey(raw: string | null | undefined): RepoKey | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
  } catch {
    return null;
  }
  const host = url.hostname
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
  const segments = url.pathname
    .split("/")
    .map((segment) => decode(segment).trim().toLowerCase())
    .filter(Boolean);
  if (!host || segments.length < 2) return null;
  const owner = segments[0];
  const name = (segments[1] ?? "").replace(/\.git$/, "");
  if (!owner || !name) return null;

  const rest = segments.slice(2);
  const browseAt = rest.findIndex(
    (segment, index) =>
      browseSegments.has(segment) &&
      (index === 0 || (index === 1 && rest[0] === "-")),
  );
  const folder = browseAt === -1 ? "" : rest.slice(browseAt + 2).join("/");
  return { repo: `${host}/${owner}/${name}`, subPath: folder || null };
}

export function repoKeysConflict(first: RepoKey, second: RepoKey): boolean {
  if (first.repo !== second.repo) return false;
  return !(first.subPath && second.subPath && first.subPath !== second.subPath);
}
