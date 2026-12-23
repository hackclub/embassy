import { repoKey, type RepoKey } from '@/lib/repoKey';

const codeHost =
	/(^|\.)(github\.com|gitlab\.[a-z.]+|codeberg\.org|bitbucket\.org|git\.[a-z0-9.-]+)$/i;
const fileLink = /^(https?:\/\/)?[^/]+\/+[^/]+\/+[^/]+(\/+-)?\/+blob\//i;

// ships without a code link stored their demo link instead
function storedRepo(url: string | null | undefined): string | null {
	const host = repoKey(url)?.repo.split('/')[0];
	return url && host && codeHost.test(host) ? url : null;
}

// a file counts as the folder it is in
function workKey(link: string): RepoKey | null {
	const key = repoKey(link);
	if (!key?.subPath || !fileLink.test(link.trim())) return key;
	return { repo: key.repo, subPath: key.subPath.split('/').slice(0, -1).join('/') || null };
}

function contains(outer: RepoKey, inner: RepoKey): boolean {
	return !outer.subPath || `${inner.subPath ?? ''}/`.startsWith(`${outer.subPath}/`);
}

export type Links = { url?: string | null; project: { githubUrl: string | null } | null };

// the link stored at shipping counts too, as the maker can change the project's later
function workKeys({ url, project }: Links): RepoKey[] {
	return [storedRepo(url), project?.githubUrl].flatMap((link) => (link && workKey(link)) || []);
}

function anyPair(
	first: Links,
	second: Links,
	match: (one: RepoKey, other: RepoKey) => boolean
): boolean {
	const others = workKeys(second);
	return workKeys(first).some((one) =>
		others.some((other) => one.repo === other.repo && match(one, other))
	);
}

export function hasRepo(links: Links): boolean {
	return workKeys(links).length > 0;
}

export function shareRepo(first: Links, second: Links): boolean {
	return anyPair(first, second, () => true);
}

// two different folders are two projects, a folder inside the other or the whole repo is not.
// only for one maker's own projects; repoKeysConflict decides between makers
export function shareWork(first: Links, second: Links): boolean {
	return anyPair(first, second, (one, other) => contains(one, other) || contains(other, one));
}
