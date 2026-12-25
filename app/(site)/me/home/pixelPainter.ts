import { dither } from '@/lib/pixel/dither';
import { inkOf } from '@/lib/pixel/inkOf';
import { glowReach, type DrawFrame } from './pixelClock';
import { pixelFields, type PixelField } from './pixelFields';
import { awayFromText, textLines } from './textLines';

const pitch = 6;
// how much ink the four sizes a pixel can have get, from faint and small to bright and big
const strengths = [0, 0x38, 0x3d, 0x4d, 0x70];
const biggest = strengths.length - 1;
const wavesPerSecond = 0.2;

type Pixel = {
	x: number;
	y: number;
	// where its corner sits in the picture
	at: number;
	base: number;
	across: number;
	along: number;
	room: number;
	glow: number;
	size: number;
};

export function pixelPainter(
	canvas: HTMLCanvasElement,
	card: HTMLElement,
	field: PixelField
): DrawFrame {
	const context = canvas.getContext('2d');
	const { clientWidth: width, clientHeight: height } = card;
	// the browser enlarges whole steps sharply by itself, so only odd zooms need more dots
	const zoom = Number.isInteger(window.devicePixelRatio) ? 1 : window.devicePixelRatio;
	canvas.width = Math.floor(width * zoom);
	canvas.height = Math.floor(height * zoom);
	canvas.style.width = `${canvas.width / zoom}px`;
	if (!context || canvas.width === 0 || canvas.height === 0) return () => {};
	const ink = inkOf(canvas);
	const inks = strengths.map((strength) => (strength ? ((strength << 24) | ink) >>> 0 : 0));
	const picture = context.createImageData(canvas.width, canvas.height);
	const dots = new Uint32Array(picture.data.buffer);
	const pixels = layOut();
	const block = Math.round(biggest * zoom);

	function layOut(): Pixel[] {
		const lines = textLines(card);
		const columns = Math.floor(width / pitch);
		const rows = Math.floor(height / pitch);
		const left = Math.floor((width - columns * pitch) / 2);
		const top = Math.floor((height - rows * pitch) / 2);
		return Array.from({ length: columns * rows }, (_, index): Pixel => {
			const column = index % columns;
			const row = Math.floor(index / columns);
			const x = left + (column + 0.5) * pitch;
			const y = top + (row + 0.5) * pitch;
			const free = awayFromText(lines, x, y);
			const { phase, strength } = pixelFields[field](x, y, width, height);
			const swing = (strength * free * biggest) / 2;
			const threshold = ((dither[(row % 4) * 4 + (column % 4)] ?? 0) + 0.5) / 16;
			return {
				x,
				y,
				at: Math.round((y - 2) * zoom) * canvas.width + Math.round((x - 2) * zoom),
				base: swing + threshold * 0.9,
				// cos(phase - time) taken apart, so a frame needs no cosine per pixel
				across: Math.cos(phase) * swing,
				along: Math.sin(phase) * swing,
				room: free * biggest,
				glow: 0,
				size: 0
			};
		}).filter((pixel) => pixel.room > 0);
	}

	function fill(pixel: Pixel) {
		const side = Math.round(pixel.size * zoom);
		for (let row = 0; row < block; row++) {
			const from = pixel.at + row * canvas.width;
			dots.fill(0, from, from + block);
			if (row < side) dots.fill(inks[pixel.size] ?? 0, from, from + side);
		}
	}

	return (seconds, mouse) => {
		const turn = seconds * wavesPerSecond * Math.PI * 2;
		const across = Math.cos(turn);
		const along = Math.sin(turn);
		let changed = false;
		for (const pixel of pixels) {
			if (pixel.glow > 0) pixel.glow = pixel.glow < 0.05 ? 0 : pixel.glow * 0.86;
			if (mouse) {
				const aside = pixel.x - mouse.x;
				const above = pixel.y - mouse.y;
				const warmth = 1 - Math.sqrt(aside * aside + above * above) / glowReach;
				if (warmth > 0) pixel.glow = Math.max(pixel.glow, warmth * pixel.room);
			}
			const light = pixel.base + pixel.across * across + pixel.along * along + pixel.glow;
			const size = Math.min(biggest, Math.floor(light));
			// most pixels stay as they were
			if (size === pixel.size) continue;
			pixel.size = size;
			fill(pixel);
			changed = true;
		}
		if (changed) context.putImageData(picture, 0, 0);
	};
}
