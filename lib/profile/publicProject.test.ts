import { beforeEach, describe, expect, it, mock } from 'bun:test';

type Project = {
	id: string;
	title: string;
	description: string | null;
	thumbnailUrl: string | null;
	githubUrl: string | null;
	demoUrl: string | null;
	standoutAt: Date | null;
	deletedAt: Date | null;
	permanentlyRejectedAt: Date | null;
	hidden: boolean;
	submissions: { userId: string; status: string; createdAt: Date }[];
};

let maker: { userId: string; username: string; isPrivate: boolean } | null = null;
let project: Project;
let listed: { id: string }[] = [];
let lastWhere: Record<string, unknown> = {};

const findFirst = async (query: {
	where: Record<string, unknown> & { id: string; submissions: { some: { status: { in: string[] } } } };
	select: { description: boolean; submissions: { where: { userId: string; status: { in: string[] } } } };
}) => {
	const { where, select } = query;
	lastWhere = where;
	const statuses = where.submissions.some.status.in;
	if (project.id !== where.id || project.deletedAt || project.permanentlyRejectedAt) return null;
	if (project.hidden || !project.submissions.some(({ status }) => statuses.includes(status))) {
		return null;
	}
	const own = select.submissions.where;
	return {
		...project,
		description: select.description ? project.description : undefined,
		submissions: project.submissions
			.filter(({ userId, status }) => userId === own.userId && own.status.in.includes(status))
			.toSorted((one, other) => +other.createdAt - +one.createdAt)
	};
};
const database = { prisma: { project: { findFirst } } };
mock.module('../prisma', () => database);
mock.module('@/lib/prisma', () => database);
mock.module('../r2', () => ({ isR2Enabled: () => true }));
mock.module('./publicProfile', () => ({
	findVisibleMaker: async (username: string) => (username === 'pixel' ? maker : null),
	listProfileProjects: async () => listed,
	ownImageKey: (url: string | null) => (url?.startsWith('own:') ? url.slice(4) : null),
	pictureToken: () => 'token',
	publicLink: (url: string | null) => (url?.startsWith('https://') ? url : null)
}));

const { findPublicProject } = await import('./publicProject');
const { projectSlug, tokenIn } = await import('./projectPath');

const slug = () => projectSlug(project.title, project.id);
const find = async () => (await findPublicProject('pixel', slug(), true))?.page ?? null;
const ship = (day: number, status = 'ACCEPTED', userId = 'owner_secret') => ({
	userId,
	status,
	createdAt: new Date(Date.UTC(2026, 11, day))
});

beforeEach(() => {
	maker = { userId: 'owner_secret', username: 'pixel', isPrivate: false };
	project = {
		id: 'project_secret',
		title: 'Moon Clock',
		description: 'Shows the moon.',
		thumbnailUrl: 'own:thumbnails/owner_secret/a.webp',
		githubUrl: 'https://github.com/example/moon',
		demoUrl: 'javascript:alert(1)',
		standoutAt: null,
		deletedAt: null,
		permanentlyRejectedAt: null,
		hidden: false,
		submissions: [ship(9), ship(12), ship(20, 'REJECTED'), ship(21, 'ACCEPTED', 'teammate')]
	};
	listed = [{ id: project.id }];
});

describe('a project page', () => {
	it('has exactly the public fields and no ids', async () => {
		const page = await find();
		expect(page).toEqual({
			username: 'pixel',
			isPrivate: false,
			slug: slug(),
			name: 'Moon Clock',
			description: 'Shows the moon.',
			pictureUrl: '/u/pixel/picture/token',
			codeUrl: 'https://github.com/example/moon',
			demoUrl: null,
			ships: 2,
			shippedOn: '12 December 2026',
			standout: false
		});
		expect(JSON.stringify(page)).not.toContain('secret');
		project.standoutAt = new Date();
		expect((await find())?.standout).toBe(true);
	});

	it('is gone for hidden, deleted, rejected and unshipped projects, even while listed', async () => {
		project.hidden = true;
		expect(await find()).toBeNull();
		project.hidden = false;
		project.deletedAt = new Date();
		expect(await find()).toBeNull();
		project.deletedAt = null;
		project.permanentlyRejectedAt = new Date();
		expect(await find()).toBeNull();
		project.permanentlyRejectedAt = null;
		for (const status of ['REJECTED', 'CHANGES_REQUESTED']) {
			project.submissions = [ship(9, status)];
			expect(await find()).toBeNull();
		}
		expect(lastWhere).toMatchObject({
			userId: 'owner_secret',
			deletedAt: null,
			permanentlyRejectedAt: null,
			profileHiddenBy: { none: { userId: 'owner_secret' } }
		});
	});

	it('is gone for banned, unknown and other people’s private pages', async () => {
		maker = null;
		expect(await find()).toBeNull();
	});

	it('looks the same in fraud review', async () => {
		const before = await find();
		project.submissions[1]!.status = 'FRAUD_REVIEW';
		expect(await find()).toEqual(before);
	});

	it('is only found under its own maker and token', async () => {
		listed = [{ id: 'another' }];
		expect(await find()).toBeNull();
		listed = [{ id: project.id }];
		for (const odd of ['moon-clock', project.id, '', `moon-clock-${'0'.repeat(10)}`]) {
			expect(await findPublicProject('pixel', odd, true)).toBeNull();
		}
		expect(await findPublicProject('other', slug(), true)).toBeNull();
	});

	it('keeps the description from signed out visitors', async () => {
		const found = await findPublicProject('pixel', slug(), false);
		expect(found?.page.name).toBe('Moon Clock');
		expect(found?.page.description).toBeNull();
	});

	it('leaves out a description with contact details', async () => {
		for (const text of ['write me at otter@example.test', 'call +1 555 010 0199 now', '   ']) {
			project.description = text;
			expect((await find())?.description).toBeNull();
		}
	});
});

describe('the address', () => {
	it('keeps its token through a rename and holds no id', () => {
		const renamed = projectSlug('Élan, no. 2!', 'project_secret');
		expect(renamed).toStartWith('elan-no-2-');
		expect(tokenIn(renamed)).toBe(tokenIn(slug()));
		expect(renamed).not.toContain('secret');
		expect(projectSlug('月の時計', 'project_secret')).toStartWith('project-');
		expect(projectSlug('a'.repeat(200), 'one').length).toBeLessThan(55);
	});

	it('never matches the other addresses under a profile', () => {
		for (const taken of ['avatar', 'join', 'picture', 'preview']) expect(tokenIn(taken)).toBeNull();
	});
});
