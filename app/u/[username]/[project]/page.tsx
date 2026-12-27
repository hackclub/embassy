import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/org';
import { clientIpFrom } from '@/lib/client-ip';
import { projectMetadata } from '@/lib/profile/preview/projectMetadata';
import { findPublicProject } from '@/lib/profile/publicProject';
import { publicPageMetadata } from '@/lib/publicPageMetadata';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';
import JoinButton from '../JoinButton';
import ProfileShell from '../ProfileShell';
import ProjectView from './ProjectView';

type Props = { params: Promise<{ username: string; project: string }> };

// per request only, so metadata and page share one quota hit and one read
const load = cache(async (username: string, project: string) => {
	const ip = clientIpFrom((await headers()).get('x-forwarded-for'));
	const limit = await rateLimitIdentifier(`${ip}:ip`, RATE_LIMITS.publicPage);
	if (!limit.allowed) return 'limited' as const;
	return findPublicProject(username, project, Boolean(await getCurrentUser()));
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { username, project } = await params;
	const found = await load(username, project);
	if (!found || found === 'limited') {
		const title = found ? 'Try again soon' : 'Page not found';
		return publicPageMetadata({ title, description: title });
	}
	return projectMetadata(found);
}

export default async function ProjectPage({ params }: Props) {
	const { username, project } = await params;
	const found = await load(username, project);
	if (!found) notFound();
	if (found === 'limited') {
		return (
			<ProfileShell>
				<p role="alert">Too many visits from your network. Try again in a minute.</p>
			</ProfileShell>
		);
	}
	const { page, font } = found;
	// the words in front of the token are only for people, so nobody can put their own there
	if (username !== page.username || project !== page.slug) {
		redirect(`/u/${page.username}/${page.slug}`);
	}
	const canJoin = !page.isPrivate && !(await getCurrentUser());
	return (
		<ProfileShell actions={canJoin ? <JoinButton username={page.username} /> : undefined}>
			<ProjectView project={page} font={font} />
		</ProfileShell>
	);
}
