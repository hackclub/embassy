import { createHash } from 'node:crypto';

const slugMaxLength = 40;

// from the id, so it survives a rename
export function projectToken(projectId: string): string {
	return createHash('sha256').update(`profile-project:${projectId}`).digest('hex').slice(0, 10);
}

export function projectSlug(title: string, projectId: string): string {
	const words = title
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.slice(0, slugMaxLength)
		.replace(/^-+|-+$/g, '');
	return `${words || 'project'}-${projectToken(projectId)}`;
}

export function tokenIn(slug: string): string | null {
	return /-([0-9a-f]{10})$/.exec(slug)?.[1] ?? null;
}
