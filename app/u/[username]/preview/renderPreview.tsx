import { ImageResponse } from 'next/og';
import type { Render } from '@/lib/profile/preview/previewCache';
import type { PreviewSource } from '@/lib/profile/preview/previewData';
import { previewFont } from '@/lib/profile/preview/previewFont';
import { avatarPicture, backdropPicture } from '@/lib/profile/preview/previewImages';
import { nameLayout, previewSize } from '@/lib/profile/preview/previewLayout';
import { accentRamps, accentSwatches } from '../accentStyles';
import PreviewPicture from './PreviewPicture';

export async function renderPreview({ profile, avatarSource }: PreviewSource): Promise<Render> {
	const { username, accent, banner, projects } = profile;
	const [font, avatar] = await Promise.all([
		previewFont(),
		avatarSource ? avatarPicture(avatarSource) : null
	]);
	const backdrop = await backdropPicture({
		banner,
		ramp: accentRamps[accent],
		seedText: username,
		avatar,
		// the light colour out of the page's own classes
		placeholder: /#[0-9a-f]{6}/.exec(accentSwatches[accent])?.[0] ?? '#ffffff'
	});
	const response = new ImageResponse(
		(
			<PreviewPicture
				username={username}
				ships={projects.length}
				backdrop={`data:image/png;base64,${backdrop.toString('base64')}`}
				showInitial={!avatar}
				layout={nameLayout(font.lineWidth(username))}
			/>
		),
		{
			...previewSize,
			fonts: [{ name: 'PixelHackers', data: font.data, weight: 400, style: 'normal' }]
		}
	);
	return {
		bytes: new Uint8Array(await response.arrayBuffer()),
		complete: !avatarSource || avatar !== null
	};
}
