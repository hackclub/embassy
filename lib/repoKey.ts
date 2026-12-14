import { normaliseRepoUrl } from "@/lib/double-dip";

export type RepoKey = { repo: string; subPath: string | null };

const browseSegments = new Set(["tree", "blob"]);

export function repoKey(raw: string | null | undefined): RepoKey | null {
  if (!raw) return null;
  const hashless = raw.split(/[?#]/)[0] ?? "";
  const normalised = normaliseRepoUrl(hashless);
  if (!normalised) return null;
  const [host = "", ...segments] = normalised.split("/");
  const cleanHost = host.replace(/^www\./, "");
  const browseAt = segments.findIndex(
    (segment, index) =>
      index >= 2 &&
      browseSegments.has(segment) &&
      (index === 2 || segments[index - 1] === "-"),
  );
  if (browseAt === -1)
    return { repo: [cleanHost, ...segments].join("/"), subPath: null };
  const repoSegments = segments.slice(
    0,
    segments[browseAt - 1] === "-" ? browseAt - 1 : browseAt,
  );
  // segments after tree/<branch> are the folder inside the repo
  const folder = segments
    .slice(browseAt + 2)
    .filter(Boolean)
    .join("/");
  return {
    repo: [cleanHost, ...repoSegments].join("/"),
    subPath: folder || null,
  };
}

export function repoKeysConflict(first: RepoKey, second: RepoKey): boolean {
  if (first.repo !== second.repo) return false;
  return !(first.subPath && second.subPath && first.subPath !== second.subPath);
}
