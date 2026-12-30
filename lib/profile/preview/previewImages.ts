import path from 'node:path';
import sharp from 'sharp';
import { proxyAvatar } from '../image';
import { paintDots } from './previewDots';
import { avatar as spot, logo, previewSize } from './previewLayout';

// unfurlers give up after a few seconds, so a slow avatar is left out instead
const pictureDeadlineMs = 3500;
const maxInputPixels = 30_000_000;

async function withDeadline<Value>(work: Promise<Value>): Promise<Value | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), pictureDeadlineMs);
	});
	try {
		return await Promise.race([work.catch(() => null), late]);
	} finally {
		clearTimeout(timer);
	}
}

function circle(size: number, fill: string): Buffer {
	const half = size / 2;
	return Buffer.from(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${half}" cy="${half}" r="${half}" fill="${fill}"/></svg>`
	);
}

export async function avatarPicture(source: string): Promise<Buffer | null> {
	const bytes = await withDeadline(
		proxyAvatar(source, false).then((found) => (found.ok ? found.arrayBuffer() : null))
	);
	if (!bytes) return null;
	try {
		// only the first frame of an animation is read
		return await sharp(bytes, { limitInputPixels: maxInputPixels })
			.resize(spot.size, spot.size, { fit: 'cover' })
			.png()
			.toBuffer();
	} catch {
		return null;
	}
}

// everything but the words: the dots, the round avatar and the logo
export async function backdropPicture(avatar: Buffer | null, placeholder: string): Promise<Buffer> {
	const face = await sharp({
		create: {
			width: spot.size,
			height: spot.size,
			channels: 4,
			background: avatar ? '#ffffff' : placeholder
		}
	})
		.composite([
			...(avatar ? [{ input: avatar }] : []),
			{ input: circle(spot.size, '#fff'), blend: 'dest-in' as const }
		])
		.png()
		.toBuffer();
	const logoArt = await sharp(path.join(process.cwd(), 'public', 'embassy-logo.png'))
		.resize(logo.width, logo.height, { fit: 'fill' })
		.png()
		.toBuffer()
		.catch(() => null);
	const { width, height } = previewSize;
	return sharp(paintDots(), { raw: { width, height, channels: 3 } })
		.composite([
			{ input: face, left: spot.left, top: spot.top },
			...(logoArt ? [{ input: logoArt, left: logo.left, top: logo.top }] : [])
		])
		.png()
		.toBuffer();
}
