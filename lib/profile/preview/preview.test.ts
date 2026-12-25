import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

// pino's pretty printer runs in a thread that does not survive between test files
const quiet = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
mock.module('@/lib/logger', () => ({ default: quiet, createLogger: () => quiet }));
mock.module('next/cache', () => ({
	unstable_cache: <Run>(run: Run) => run,
	revalidateTag: () => {}
}));
mock.module('@/lib/active-user', () => ({ getActiveUser: async () => ({ id: 'owner' }) }));

type Maker = {
	isPublic: boolean;
	bannedAt?: Date;
	bio?: string;
	accent?: string;
	banner?: string;
};

const makers = new Map<string, Maker>();

type ProjectWhere = {
	submissions: { some: { status: { in: string[] } } };
	profileHiddenBy: { none: { userId: string } };
};
let projects: { title: string; status: string; hidden?: boolean }[] = [];

mock.module('@/lib/prisma', () => ({
	prisma: {
		makerProfile: {
			findUnique: async ({ where }: { where: { username: string } }) => {
				const found = makers.get(where.username);
				if (!found) return null;
				return {
					userId: 'owner',
					isPublic: found.isPublic,
					bio: found.bio ?? null,
					links: [],
					accent: found.accent ?? 'violet',
					banner: found.banner ?? 'sunset',
					font: 'pixel',
					funTag: null,
					stickers: [],
					user: {
						bannedAt: found.bannedAt ?? null,
						image: null,
						slackId: null,
						profileBadgeAwards: [],
						profileTagAwards: []
					}
				};
			}
		},
		project: {
			findMany: async ({ where }: { where: ProjectWhere }) =>
				projects
					.filter(
						(project) =>
							where.submissions.some.status.in.includes(project.status) &&
							!(project.hidden && where.profileHiddenBy.none.userId === 'owner')
					)
					.map(({ title }) => ({ title, thumbnailUrl: null, githubUrl: null, demoUrl: null }))
		},
		profileBadgePicture: { findMany: async () => [] },
		profileEmojiBlock: { findMany: async () => [] }
	}
}));

mock.module('@/lib/rate-limit', () => ({
	RATE_LIMITS: {},
	rateLimit: async () => ({ allowed: true }),
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));

let renders = 0;
let drawnShips = 0;
mock.module('../../../app/u/[username]/preview/renderPreview', () => ({
	renderPreview: async ({ profile }: { profile: { projects: unknown[] } }) => {
		renders++;
		drawnShips = profile.projects.length;
		return { bytes: new Uint8Array([1, 2, 3]), complete: true };
	}
}));

const { GET } = await import('../../../app/u/[username]/preview/[version]/route');
const { loadPreview, previewVersion } = await import('./previewData');
const { profileMetadata } = await import('./previewMetadata');
const { getPublicProfile } = await import('../publicProfile');

const ask = (username: string, version = 'any') =>
	GET(new Request(`http://localhost/u/${username}/preview/${version}`), {
		params: Promise.resolve({ username })
	});

const realSecret = process.env.AUTH_SECRET;

afterEach(() => {
	if (realSecret === undefined) delete process.env.AUTH_SECRET;
	else process.env.AUTH_SECRET = realSecret;
});

beforeEach(() => {
	makers.clear();
	projects = [];
	renders = 0;
});

describe('profile link preview', () => {
	it('answers unknown, private, staff hidden and banned exactly alike', async () => {
		// hiding by staff switches the page off, and the signed in caller here is its owner
		makers.set('private', { isPublic: false });
		makers.set('hidden', { isPublic: false });
		makers.set('banned', { isPublic: true, bannedAt: new Date() });
		const answers = await Promise.all(
			['nobody', 'private', 'hidden', 'banned'].map(async (username) => {
				const response = await ask(username);
				return [response.status, [...response.headers], await response.text()];
			})
		);
		expect(answers[0]![0]).toBe(404);
		for (const answer of answers) expect(answer).toEqual(answers[0]!);
		expect(renders).toBe(0);
	});

	it('stops serving a kept picture as soon as the page is private', async () => {
		makers.set('pixel', { isPublic: true });
		expect((await ask('pixel')).status).toBe(200);
		expect((await ask('pixel')).headers.get('Cache-Control')).toBe('public, max-age=300');
		expect(renders).toBe(1);
		makers.set('pixel', { isPublic: false });
		expect((await ask('pixel')).status).toBe(404);
	});

	it('changes the address when something drawn changes', async () => {
		makers.set('pixel', { isPublic: true });
		const first = (await loadPreview('pixel'))!.version;
		expect((await loadPreview('pixel'))!.version).toBe(first);
		makers.set('pixel', { isPublic: true, accent: 'red' });
		const second = (await loadPreview('pixel'))!.version;
		expect(second).not.toBe(first);
		makers.set('pixel', { isPublic: true, accent: 'red', banner: 'stars' });
		const third = (await loadPreview('pixel'))!.version;
		expect(third).not.toBe(second);
		// not drawn, so the same picture
		makers.set('pixel', { isPublic: true, accent: 'red', banner: 'stars', bio: 'new' });
		expect((await loadPreview('pixel'))!.version).toBe(third);

		const metadata = await profileMetadata((await getPublicProfile('pixel'))!);
		expect(JSON.stringify(metadata.openGraph)).toContain(
			`/u/pixel/preview/${(await loadPreview('pixel'))!.version}`
		);
		expect(metadata.twitter).toMatchObject({ card: 'summary_large_image' });
		expect(metadata.robots).toEqual({ index: false, follow: false });
	});

	it('counts only the projects a visitor can see', async () => {
		makers.set('pixel', { isPublic: true });
		projects = [{ title: 'shown', status: 'ACCEPTED' }];
		const { version } = (await loadPreview('pixel'))!;
		projects.push(
			{ title: 'hidden', status: 'ACCEPTED', hidden: true },
			{ title: 'unshipped', status: 'DRAFT' }
		);
		expect((await loadPreview('pixel'))!.version).toBe(version);
		await ask('pixel');
		expect(drawnShips).toBe(1);
		const metadata = await profileMetadata((await getPublicProfile('pixel'))!);
		expect(metadata.description).toBe('pixel has shipped 1 project on Hack Club Embassy.');
		projects.push({ title: 'second', status: 'SUBMITTED' });
		expect((await loadPreview('pixel'))!.version).not.toBe(version);
	});

	it('uses the avatar in the version only under a secret', async () => {
		makers.set('pixel', { isPublic: true });
		const profile = (await getPublicProfile('pixel'))!;
		const version = (secret: string, avatar: string) => {
			process.env.AUTH_SECRET = secret;
			return previewVersion(profile, avatar);
		};
		const first = version('one', 'https://avatars.test/U1');
		expect(version('one', 'https://avatars.test/U1')).toBe(first);
		expect(version('two', 'https://avatars.test/U1')).not.toBe(first);
		expect(version('one', 'https://avatars.test/U2')).not.toBe(first);
		expect(version('', 'https://avatars.test/U1')).toBe(version('', 'https://avatars.test/U2'));
	});

	it('puts no picture in the metadata of a switched off page', async () => {
		makers.set('pixel', { isPublic: false, bio: 'secret' });
		const metadata = await profileMetadata((await getPublicProfile('pixel'))!);
		expect(JSON.stringify(metadata)).not.toContain('secret');
		expect(metadata.openGraph?.images).toEqual([]);
	});
});
