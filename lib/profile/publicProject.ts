import { prisma } from '../prisma';
import { isR2Enabled } from '../r2';
import { containsOffensiveWord } from '../wordCheck';
import { projectSlug, projectToken, tokenIn } from './projectPath';
import {
	findVisibleMaker,
	listProfileProjects,
	ownImageKey,
	pictureToken,
	publicLink
} from './publicProfile';
import { containsContactDetails } from './publicText';
import { shippedProjectWhere, shippedStatuses } from './shipped';

export type PublicProjectPage = {
	username: string;
	isPrivate: boolean;
	slug: string;
	name: string;
	description: string | null;
	pictureUrl: string | null;
	codeUrl: string | null;
	demoUrl: string | null;
	ships: number;
	shippedOn: string | null;
	standout: boolean;
};

function publicDescription(text: string | null): string | null {
	const shown = text?.trim();
	if (!shown || containsContactDetails(shown) || containsOffensiveWord(shown)) return null;
	return shown;
}

function dayOf(date: Date): string {
	return date.toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

export async function findPublicProject(username: string, slug: string, signedIn: boolean) {
	const token = tokenIn(slug);
	const maker = token ? await findVisibleMaker(username) : null;
	if (!maker) return null;
	const listed = (await listProfileProjects(maker.userId)).find(
		(project) => projectToken(project.id) === token
	);
	if (!listed) return null;
	// asked again, because the list is kept for a minute
	const project = await prisma.project.findFirst({
		where: {
			...shippedProjectWhere(maker.userId),
			id: listed.id,
			profileHiddenBy: { none: { userId: maker.userId } }
		},
		select: {
			id: true,
			title: true,
			// written for signed in makers, who already see it on Explore
			description: signedIn,
			thumbnailUrl: true,
			githubUrl: true,
			demoUrl: true,
			standoutAt: true,
			submissions: {
				where: { userId: maker.userId, status: { in: [...shippedStatuses] } },
				orderBy: { createdAt: 'desc' },
				select: { createdAt: true }
			}
		}
	});
	if (!project) return null;
	const pictureKey = isR2Enabled() ? ownImageKey(project.thumbnailUrl) : null;
	const last = project.submissions[0];
	const page: PublicProjectPage = {
		username: maker.username,
		isPrivate: maker.isPrivate,
		slug: projectSlug(project.title, project.id),
		name: project.title,
		description: publicDescription(project.description ?? null),
		pictureUrl: pictureKey ? `/u/${maker.username}/picture/${pictureToken(pictureKey)}` : null,
		codeUrl: publicLink(project.githubUrl),
		demoUrl: publicLink(project.demoUrl),
		ships: project.submissions.length,
		shippedOn: last ? dayOf(last.createdAt) : null,
		standout: project.standoutAt !== null
	};
	// server only, except the page
	return { page, pictureKey, accent: maker.accent, banner: maker.banner, font: maker.font };
}
