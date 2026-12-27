import { dither } from '@/lib/pixel/dither';

const greys = [20, 72, 130, 188];

type Box = { x: number; y: number; width: number; height: number };

// the part that is not see-through, so a wide or padded cut-out still fills its square
function solidPart(image: HTMLImageElement): Box {
	const full = {
		x: 0,
		y: 0,
		width: image.naturalWidth,
		height: image.naturalHeight
	};
	const canvas = document.createElement('canvas');
	canvas.width = full.width;
	canvas.height = full.height;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (!context) return full;
	context.drawImage(image, 0, 0);
	const { data } = context.getImageData(0, 0, full.width, full.height);
	let left = full.width;
	let top = full.height;
	let right = -1;
	let bottom = -1;
	for (let pixel = 0; pixel < data.length / 4; pixel++) {
		if ((data[pixel * 4 + 3] ?? 0) <= 110) continue;
		const x = pixel % full.width;
		const y = Math.floor(pixel / full.width);
		left = Math.min(left, x);
		right = Math.max(right, x);
		top = Math.min(top, y);
		bottom = Math.max(bottom, y);
	}
	if (right < left) return full;
	return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

const widest = 1.75;

export type Cutout = { image: HTMLImageElement; part: Box; aspect: number };

// measured once per picture. never from the block count, the two would chase each other
export function cutOut(image: HTMLImageElement): Cutout {
	const part = solidPart(image);
	return {
		image,
		part,
		aspect: Math.min(widest, Math.max(1, part.width / part.height))
	};
}

function blank(width: number, height: number): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(width));
	canvas.height = Math.max(1, Math.round(height));
	return canvas;
}

function drawn(
	image: HTMLImageElement,
	part: Box,
	canvas: HTMLCanvasElement,
	share: number,
	options?: CanvasRenderingContext2DSettings
): HTMLCanvasElement {
	const fit = share * Math.min(canvas.width / part.width, canvas.height / part.height);
	const width = part.width * fit;
	const height = part.height * fit;
	const left = (canvas.width - width) / 2;
	const top = (canvas.height - height) / 2;
	const context = canvas.getContext('2d', options);
	if (!context) return canvas;
	context.imageSmoothingQuality = 'high';
	context.drawImage(image, part.x, part.y, part.width, part.height, left, top, width, height);
	return canvas;
}

function greyBlocks(source: HTMLCanvasElement) {
	const grey = blank(source.width, source.height);
	const picture = source
		.getContext('2d', { willReadFrequently: true })
		?.getImageData(0, 0, source.width, source.height);
	const solid: boolean[] = [];
	if (!picture) return { grey: source, solid };
	const { data } = picture;
	const lightAt = (index: number) =>
		0.3 * (data[index] ?? 0) + 0.6 * (data[index + 1] ?? 0) + 0.1 * (data[index + 2] ?? 0);
	// stretched to the picture's own range, so a dark or pale photo still reads in four greys
	let darkest = 255;
	let lightest = 0;
	for (let index = 0; index < data.length; index += 4) {
		const filled = (data[index + 3] ?? 0) > 110;
		solid.push(filled);
		data[index + 3] = filled ? 255 : 0;
		if (!filled) continue;
		darkest = Math.min(darkest, lightAt(index));
		lightest = Math.max(lightest, lightAt(index));
	}
	const range = Math.max(1, lightest - darkest);
	for (let index = 0; index < data.length; index += 4) {
		const pixel = index / 4;
		const threshold =
			dither[(Math.floor(pixel / source.width) % 4) * 4 + ((pixel % source.width) % 4)] ?? 0;
		const light = (lightAt(index) - darkest) / range;
		const level = Math.min(3, Math.floor(Math.max(0, light) * 3 + threshold / 16));
		data.fill(greys[level] ?? 0, index, index + 3);
	}
	grey.getContext('2d')?.putImageData(picture, 0, 0);
	return { grey, solid };
}

export type Picture = {
	columns: number;
	rows: number;
	width: number;
	height: number;
	blocks: HTMLCanvasElement;
	solid: boolean[];
	real: () => HTMLCanvasElement;
};

// rows of blocks set the size, so they match from picture to picture. cell is one block in real pixels
export function preparePicture(
	{ image, part, aspect }: Cutout,
	rows: number,
	cell: number,
	share = 1
): Picture {
	const columns = 2 * Math.floor((rows * aspect) / 2);
	const width = columns * cell;
	const height = rows * cell;
	const { grey, solid } = greyBlocks(
		drawn(image, part, blank(columns, rows), share, { willReadFrequently: true })
	);
	let sharp: HTMLCanvasElement | null = null;
	return {
		columns,
		rows,
		width,
		height,
		blocks: grey,
		solid,
		real: () => (sharp ??= drawn(image, part, blank(width, height), share))
	};
}
