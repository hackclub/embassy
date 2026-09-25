/**
 * Unauthenticated GitHub REST metadata for public repos, server-side only.
 *
 * GitHub's public API allows unauthenticated requests at 60/hour per
 * originating IP, so every fetch goes through three layers:
 *  1. in-flight dedupe — concurrent renders of the same repo share one request
 *  2. process cache with a 30-min fresh TTL (successes) / 5-min (failures)
 *  3. stale-while-revalidate — expired entries are served immediately while a
 *     single background refresh updates them, so a page render never burns a
 *     budget slot per card and API failures degrade to the last good value.
 *
 * Nothing here throws: unparseable URLs, rate limits, and network failures all
 * resolve to `null` and the card simply renders without GitHub metadata.
 */

export type RepoMeta = {
  owner: string;
  repo: string;
  description: string | null;
  isPrivate: boolean;
  htmlUrl: string;
};

const FRESH_MS = 30 * 60 * 1000;
const FAILURE_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;

type Entry = { meta: RepoMeta | null; expires: number };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<RepoMeta | null>>();

function parseRepo(
  url: string,
): { owner: string; repo: string } | null {
  const m =
    /^https?:\/\/(?:www\.)?github\.com\/([^/,\s]+)\/([^/,?#]+?)(?:\.git)?\/?(?:[?#].*)?$/.exec(
      url.trim(),
    );
  if (!m) return null;
  const owner = m[1];
  const repo = m[2];
  if (!owner || !repo) return null;
  return { owner, repo };
}

async function ghFetch<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "hackclub-embassy",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

type RepoPayload = {
  stargazers_count?: unknown;
  description?: unknown;
  private?: unknown;
  html_url?: unknown;
  languages_url?: unknown;
};

async function fetchRepo(
  owner: string,
  repo: string,
): Promise<RepoMeta | null> {
  const data = await ghFetch<RepoPayload>(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
  );
  if (!data) return null;

  const htmlUrl =
    typeof data.html_url === "string" ? data.html_url : `https://github.com/${owner}/${repo}`;

  // One request, not two. Languages used to be read from data.languages_url,
  // but nothing displayed them, so it was a second rate-limited GitHub call per
  // uncached repo spent on data we threw away. The repo payload already carries
  // everything the card uses.
  return {
    owner,
    repo,
    description:
      typeof data.description === "string" && data.description.trim()
        ? data.description.trim()
        : null,
    isPrivate: Boolean(data.private),
    htmlUrl,
  };
}

export async function getRepoMeta(
  githubUrl: string | null | undefined,
): Promise<RepoMeta | null> {
  if (!githubUrl) return null;
  const parsed = parseRepo(githubUrl);
  if (!parsed) return null;
  const key = `${parsed.owner}/${parsed.repo}`.toLowerCase();

  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.meta;

  if (hit) {
    // stale: serve what we have, refresh once in the background
    if (!inflight.has(key)) {
      const refresh = fetchRepo(parsed.owner, parsed.repo)
        .then((meta) => {
          cache.set(key, {
            meta: meta ?? hit.meta, // keep last-good on failure
            expires: Date.now() + (meta ? FRESH_MS : FAILURE_MS),
          });
          return meta;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, refresh);
      void refresh.catch(() => undefined);
    }
    return hit.meta;
  }

  let pending = inflight.get(key);
  if (!pending) {
    pending = fetchRepo(parsed.owner, parsed.repo)
      .then((meta) => {
        cache.set(key, {
          meta,
          expires: Date.now() + (meta ? FRESH_MS : FAILURE_MS),
        });
        return meta;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}
