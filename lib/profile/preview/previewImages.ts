import path from 'node:path';
import sharp from 'sharp';
import { bannerPatterns, seedFrom } from '../bannerPatterns';
import type { Banner } from '../banners';
import { proxyAvatar } from '../image';
import { paintInto, rampWords, withHalfSteps } from '../pixelPaint';
import { bannerCell, frame, logo, previewSize } from './previewLayout';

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

// a square with two pixel steps cut out of each corner
function steppedSquare(size: number, fill: string): Buffer {
	const one = frame.step;
	const two = frame.step * 2;
	const boxes = [
		[two, 0, size - two * 2, size],
		[one, one, size - one * 2, size - one * 2],
		[0, two, size, size - two * 2]
	].map(
		([left, top, width, height]) =>
			`<rect x="${left}" y="${top}" width="${width}" height="${height}" fill="${fill}"/>`
	);
	return Buffer.from(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${boxes.join('')}</svg>`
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
			.resize(frame.picture, frame.picture, { fit: 'cover' })
			.png()
			.toBuffer();
	} catch {
		return null;
	}
}

// everything but the words: the banner over the whole picture, the framed avatar and the logo
export async function backdropPicture({
	banner,
	ramp,
	seedText,
	avatar,
	placeholder
}: {
	banner: Banner;
	ramp: readonly string[];
	seedText: string;
	avatar: Buffer | null;
	placeholder: string;
}): Promise<Buffer> {
	const width = previewSize.width / bannerCell;
	const height = previewSize.height / bannerCell;
	const values = new Float32Array(width * height);
	bannerPatterns[banner]({ width, height, seed: seedFrom(seedText) }, values);
	const pixels = new Uint32Array(values.length);
	paintInto(values, rampWords(withHalfSteps(ramp)), pixels);
	const face = await sharp({
		create: {
			width: frame.picture,
			height: frame.picture,
			channels: 4,
			background: avatar ? '#ffffff' : placeholder
		}
	})
		.composite([
			...(avatar ? [{ input: avatar }] : []),
			{ input: steppedSquare(frame.picture, '#fff'), blend: 'dest-in' as const }
		])
		.png()
		.toBuffer();
	const logoArt = await sharp(path.join(process.cwd(), 'public', 'embassy-logo.png'))
		.resize(logo.width, logo.height, { fit: 'fill', kernel: 'nearest' })
		.png()
		.toBuffer()
		.catch(() => null);
	return sharp(Buffer.from(pixels.buffer), { raw: { width, height, channels: 4 } })
		.resize(previewSize.width, previewSize.height, { kernel: 'nearest' })
		.composite([
			{
				input: steppedSquare(frame.picture + frame.border * 2, '#fff'),
				left: frame.left,
				top: frame.top
			},
			{ input: face, left: frame.left + frame.border, top: frame.top + frame.border },
			...(logoArt ? [{ input: logoArt, left: logo.left, top: logo.top }] : [])
		])
		.png()
		.toBuffer();
}
