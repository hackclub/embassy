import { describe, expect, it, mock } from 'bun:test';

const row = (id: string, userId: string) => ({
	id,
	title: id,
	description: null,
	thumbnailUrl: null,
	demoUrl: null,
	githubUrl: null,
	track: 'software',
	userId,
	user: { slackId: null },
	submissions: []
});

mock.module('next/cache', () => ({
	revalidateTag: () => {},
	unstable_cache: <Run>(run: Run) => run
}));
mock.module('@/lib/org', () => ({ getCurrentUserWithRole: async () => ({ id: 'viewer' }) }));
mock.module('@/lib/prisma', () => ({
	prisma: {
		project: {
			findMany: async () => [
				row('shown', 'secretOwner'),
				row('tucked', 'secretOwner'),
				row('quiet', 'secretPrivate')
			]
		},
		submission: { findMany: async () => [] },
		profileHiddenProject: {
			findMany: async () => [
				{ userId: 'secretOwner', projectId: 'tucked' },
				// someone else hiding it from their own page changes nothing
				{ userId: 'secretPrivate', projectId: 'shown' }
			]
		}
	}
}));
mock.module('@/lib/profile/publicHandles', () => ({
	publicHandles: async () => new Map([['secretOwner', 'ada']])
}));
mock.module('./slackAuthors', () => ({
	slackNamesFor: async () => new Map(),
	authorName: () => 'a maker'
}));

const { listExploreProjects, listFollowingProjects } = await import('./exploreData');
const { loadMoreExploreProjects } = await import('./actions');

describe('explore author links', () => {
	it('links a public maker unless they hid the project from their page', async () => {
		const page = await listExploreProjects();
		expect(page.projects.map((project) => project.authorHandle)).toEqual(['ada', null, null]);
	});

	it('hands the client no user ids, on first load or load more', async () => {
		const pages = await Promise.all([
			listExploreProjects(),
			listFollowingProjects('viewer'),
			loadMoreExploreProjects('shown'),
			loadMoreExploreProjects('shown', true)
		]);
		const sent = JSON.stringify(pages);
		expect(sent).toContain('ada');
		expect(sent).not.toContain('secret');
		expect(sent).not.toContain('userId');
	});
});
