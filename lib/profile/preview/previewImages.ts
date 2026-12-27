import path from 'node:path';
import sharp from 'sharp';
import { bannerPatterns, seedFrom } from '../bannerPatterns';
import type { Banner } from '../banners';
import { proxyAvatar, proxyStoredImage } from '../image';
import { paintInto, rampWords, withHalfSteps } from '../pixelPaint';
import { bannerCell, frame, logo, previewSize, projectFrame } from './previewLayout';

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
			.resize(frame.picture, frame.picture, { fit: 'cover' })
			.png()
			.toBuffer();
	} catch {
		return null;
	}
}

function bannerPicture(banner: Banner, ramp: readonly string[], seedText: string) {
	const width = previewSize.width / bannerCell;
	const height = previewSize.height / bannerCell;
	const values = new Float32Array(width * height);
	bannerPatterns[banner]({ width, height, seed: seedFrom(seedText) }, values);
	const pixels = new Uint32Array(values.length);
	paintInto(values, rampWords(withHalfSteps(ramp)), pixels);
	return sharp(Buffer.from(pixels.buffer), { raw: { width, height, channels: 4 } }).resize(
		previewSize.width,
		previewSize.height,
		{ kernel: 'nearest' }
	);
}

async function logoLayer() {
	const input = await sharp(path.join(process.cwd(), 'public', 'embassy-logo.png'))
		.resize(logo.width, logo.height, { fit: 'fill', kernel: 'nearest' })
		.png()
		.toBuffer()
		.catch(() => null);
	return input ? [{ input, left: logo.left, top: logo.top }] : [];
}

export async function projectPreview({
	banner,
	ramp,
	seedText,
	pictureKey
}: {
	banner: Banner;
	ramp: readonly string[];
	seedText: string;
	pictureKey: string;
}): Promise<Buffer | null> {
	const bytes = await withDeadline(
		proxyStoredImage(pictureKey, false).then((found) => (found.ok ? found.arrayBuffer() : null))
	);
	if (!bytes) return null;
	const { width, height, border } = projectFrame;
	try {
		const framed = await sharp(bytes, { limitInputPixels: maxInputPixels })
			.resize(width, height, { fit: 'inside' })
			.flatten({ background: '#ffffff' })
			.extend({ top: border, bottom: border, left: border, right: border, background: '#ffffff' })
			.png()
			.toBuffer({ resolveWithObject: true });
		return await bannerPicture(banner, ramp, seedText)
			.composite([
				{
					input: framed.data,
					left: Math.round((previewSize.width - framed.info.width) / 2),
					top: Math.round((previewSize.height - framed.info.height) / 2)
				},
				...(await logoLayer())
			])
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
			{ input: circle(frame.picture, '#fff'), blend: 'dest-in' as const }
		])
		.png()
		.toBuffer();
	return bannerPicture(banner, ramp, seedText)
		.composite([
			{
				input: circle(frame.picture + frame.border * 2, '#fff'),
				left: frame.left,
				top: frame.top
			},
			{ input: face, left: frame.left + frame.border, top: frame.top + frame.border },
			...(await logoLayer())
		])
		.png()
		.toBuffer();
}
