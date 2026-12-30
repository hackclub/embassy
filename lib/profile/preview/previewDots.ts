import { previewSize } from './previewLayout';

const ground = [0x1d, 0x1d, 0x22] as const;
const light = [0xec, 0xeb, 0xe8] as const;
const order = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const step = 10;
const sides = [0, 2, 4, 6, 7];
const strengths = [0, 0.1, 0.15, 0.22, 0.32];

// rings of fine dots from the top right corner, faded out before they reach the name
function dotLevel(column: number, row: number): number {
	const away = Math.hypot(column * step + 5 - 1240, (row * step - 35) * 1.1);
	const swell = Math.min(1, Math.max(0, 1.15 - away / 760)) * 2;
	const threshold = (order[(row % 4) * 4 + (column % 4)]! + 0.5) / 16;
	const level = Math.floor(swell + threshold * 0.9 + Math.cos(away / 24) * swell * 0.8);
	return Math.min(4, Math.max(0, level));
}

export function paintDots(): Buffer {
	const { width, height } = previewSize;
	const pixels = Buffer.alloc(width * height * 3);
	for (let index = 0; index < pixels.length; index++) pixels[index] = ground[index % 3]!;
	for (let row = 0; row * step < height; row++) {
		for (let column = 0; column * step < width; column++) {
			const level = dotLevel(column, row);
			const side = sides[level]!;
			const start = Math.floor((step - side) / 2);
			const shade = ground.map((value, channel) =>
				Math.round(value + (light[channel]! - value) * strengths[level]!)
			);
			for (let down = 0; down < side; down++) {
				for (let right = 0; right < side; right++) {
					const x = column * step + start + right;
					const y = row * step + start + down;
					pixels.set(shade, (y * width + x) * 3);
				}
			}
		}
	}
	return pixels;
}
