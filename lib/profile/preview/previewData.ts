import { createHash, createHmac } from 'node:crypto';
import { avatarRevision } from '../../avatar';
import { getBaseUrl } from '../../base-url';
import { findVisibleMaker, getPublicProfile, type PublicProfile } from '../publicProfile';

// raise it when the drawing changes, so chat apps fetch the picture again
const layoutVersion = 3;

// the avatar's address can hold a slack id, and a plain hash of it could be guessed offline. so it
// is only used under a secret
export function previewVersion(profile: PublicProfile, avatarSource: string | null): string {
	const secret = process.env.AUTH_SECRET?.trim();
	const drawn = [
		layoutVersion,
		profile.username,
		profile.accent,
		profile.banner,
		profile.projects.length,
		secret && avatarSource ? avatarRevision(avatarSource) : null
	];
	const hash = secret ? createHmac('sha256', secret) : createHash('sha256');
	return hash.update(`profile-preview:${JSON.stringify(drawn)}`).digest('hex').slice(0, 16);
}

// only ever what a signed out visitor sees, even when the maker is the one asking
export async function loadPreview(username: string) {
	const maker = await findVisibleMaker(username);
	if (!maker || maker.isPrivate) return null;
	const profile = await getPublicProfile(maker.username);
	if (!profile || profile.isPrivate) return null;
	return {
		profile,
		// server only, like the user id
		avatarSource: maker.avatarSource,
		userId: maker.userId,
		version: previewVersion(profile, maker.avatarSource)
	};
}

export type PreviewSource = NonNullable<Awaited<ReturnType<typeof loadPreview>>>;

export function previewUrl(username: string, version: string): string {
	return new URL(`/u/${username}/preview/${version}`, getBaseUrl()).toString();
}
