import { publicPageMetadata } from '../../publicPageMetadata';
import { findVisibleMaker, type PublicProfile } from '../publicProfile';
import { previewUrl, previewVersion } from './previewData';
import { previewSize } from './previewLayout';

export async function profileMetadata(profile: PublicProfile) {
	const { username, bio, projects } = profile;
	// the maker looking at their own switched off page: nothing to share
	if (profile.isPrivate) return publicPageMetadata({ title: username, description: username });
	const shipped = projects.length
		? `${username} has shipped ${projects.length} ${projects.length === 1 ? 'project' : 'projects'} on Hack Club Embassy.`
		: `${username} is making things on Hack Club Embassy.`;
	const maker = await findVisibleMaker(username);
	if (!maker || maker.isPrivate) {
		return publicPageMetadata({ title: username, description: username });
	}
	return publicPageMetadata({
		title: username,
		description: bio || shipped,
		imageUrl: previewUrl(username, previewVersion(profile, maker.avatarSource)),
		imageSize: { ...previewSize, alt: `${username}'s page on Hack Club Embassy` }
	});
}
