import { dither } from '@/lib/pixel/dither';
import type { Picture } from './pixelLevels';

export type Spot = { x: number; y: number };

// how loose the edge of the wave is, in parts of the whole time
const ragged = 0.35;

// when each block turns, from 0 to 1: a wave out from the spot, measured on the object alone
export function turnTimes(
	{ columns, rows, solid }: Pick<Picture, 'columns' | 'rows' | 'solid'>,
	spot: Spot
): Float32Array {
	const times = new Float32Array(columns * rows);
	let nearest = Infinity;
	let farthest = 0;
	for (let index = 0; index < times.length; index++) {
		const across = (index % columns) + 0.5 - spot.x;
		const down = Math.floor(index / columns) + 0.5 - spot.y;
		const distance = Math.hypot(across, down);
		times[index] = distance;
		if (!solid[index]) continue;
		nearest = Math.min(nearest, distance);
		farthest = Math.max(farthest, distance);
	}
	const span = Math.max(1, farthest - nearest);
	for (let index = 0; index < times.length; index++) {
		const reached = Math.min(1, Math.max(0, ((times[index] ?? 0) - nearest) / span));
		const row = Math.floor(index / columns) % 4;
		const grain = ((dither[row * 4 + ((index % columns) % 4)] ?? 0) + 1) / 16;
		times[index] = reached * (1 - ragged) + grain * ragged;
	}
	return times;
}

export type Resolver = {
	aim: (spot: Spot) => void;
	draw: (time: number) => void;
};

// a block is either grey or the real picture, never something in between: that read as a blur
export function createResolver(context: CanvasRenderingContext2D, picture: Picture): Resolver {
	const { columns, rows, width, height } = picture;
	let times: Float32Array = new Float32Array(columns * rows);
	let stage: { scratch: CanvasRenderingContext2D; mask: CanvasRenderingContext2D } | null = null;

	function setUp() {
		if (stage) return stage;
		const scratch = document.createElement('canvas');
		scratch.width = width;
		scratch.height = height;
		const mask = document.createElement('canvas');
		mask.width = columns;
		mask.height = rows;
		const scratchContext = scratch.getContext('2d');
		const maskContext = mask.getContext('2d');
		if (!scratchContext || !maskContext) return null;
		stage = { scratch: scratchContext, mask: maskContext };
		return stage;
	}

	function draw(time: number) {
		context.globalCompositeOperation = 'source-over';
		context.imageSmoothingEnabled = false;
		context.clearRect(0, 0, width, height);
		if (time >= 1) {
			context.drawImage(picture.real(), 0, 0);
			return;
		}
		context.drawImage(picture.blocks, 0, 0, width, height);
		const ready = time > 0 ? setUp() : null;
		if (!ready) return;
		const { scratch, mask } = ready;
		const turned = new ImageData(columns, rows);
		for (let index = 0; index < times.length; index++) {
			if ((times[index] ?? 1) <= time) turned.data[index * 4 + 3] = 255;
		}
		mask.putImageData(turned, 0, 0);
		// the grey goes first, so none of it shows where the real edge is finer
		context.globalCompositeOperation = 'destination-out';
		context.drawImage(mask.canvas, 0, 0, width, height);
		scratch.imageSmoothingEnabled = false;
		scratch.globalCompositeOperation = 'copy';
		scratch.drawImage(mask.canvas, 0, 0, width, height);
		scratch.globalCompositeOperation = 'source-in';
		scratch.drawImage(picture.real(), 0, 0);
		context.globalCompositeOperation = 'source-over';
		context.drawImage(scratch.canvas, 0, 0);
	}

	return {
		aim: (spot) => {
			times = turnTimes(picture, spot);
		},
		draw
	};
}
