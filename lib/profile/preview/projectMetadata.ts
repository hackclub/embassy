import { createHash } from 'node:crypto';
import type { Metadata } from 'next';
import { getBaseUrl } from '../../base-url';
import { publicPageMetadata } from '../../publicPageMetadata';
import { pictureToken } from '../publicProfile';
import type { findPublicProject } from '../publicProject';
import { loadPreview, previewUrl } from './previewData';
import { previewSize } from './previewLayout';

export type FoundProject = NonNullable<Awaited<ReturnType<typeof findPublicProject>>>;

// raise it when the drawing changes, so chat apps fetch the picture again
const layoutVersion = 1;

export async function projectMetadata({
	page,
	pictureKey,
	accent,
	banner
}: FoundProject): Promise<Metadata> {
	const { name, username, slug } = page;
	if (page.isPrivate) return publicPageMetadata({ title: name, description: name });
	const title = `${name} by ${username}`;
	const description = `${username} shipped ${name} on Hack Club Embassy.`;
	const imageSize = { ...previewSize, alt: `A picture of ${name}` };
	if (!pictureKey) {
		const maker = await loadPreview(username);
		return publicPageMetadata({
			title,
			description,
			imageUrl: maker && previewUrl(username, maker.version),
			imageSize: { ...imageSize, alt: `${username}'s page on Hack Club Embassy` }
		});
	}
	const version = createHash('sha256')
		.update(JSON.stringify([layoutVersion, pictureToken(pictureKey), username, accent, banner]))
		.digest('hex')
		.slice(0, 16);
	return publicPageMetadata({
		title,
		description,
		imageUrl: new URL(`/u/${username}/${slug}/preview/${version}`, getBaseUrl()).toString(),
		imageSize
	});
}
