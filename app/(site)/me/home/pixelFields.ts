type Flow = (
	x: number,
	y: number,
	width: number,
	height: number
) => { phase: number; strength: number };

const clamp = (value: number) => Math.min(1, Math.max(0, value));

// where a card's wave is at a spot, and how much of it shows there. waves run outwards from where phase is 0
export const pixelFields = {
	// around the dinosaur
	rays: (x, y, width, height) => {
		const right = x - (width - 68);
		const below = y - height / 2;
		return {
			phase: Math.atan2(below, right) * 14,
			strength: clamp(1.1 - Math.hypot(right, below) / (width * 0.6))
		};
	},
	rings: (x, y, width, height) => ({
		phase: Math.hypot(x - width, y) / 7,
		strength: clamp((y / height) * 1.4 - 0.35 + (x / width) * 0.3)
	}),
	// out of the megaphone
	echo: (x, y, width, height) => ({
		phase: Math.hypot(x - width, (y - 4) * 1.2) / 9,
		strength: clamp(1.05 - Math.hypot(x - width, y) / (width * 0.8) + (y / height) * 0.2)
	}),
	// out of the streak number
	ripples: (x, y, width) => {
		const far = Math.hypot(x - width / 2, (y - 34) * 1.15);
		return { phase: far / 6.5, strength: clamp(far / 95) * clamp(1.35 - far / 330) };
	},
	diamonds: (x, y, width, height) => ({
		phase: (Math.abs(x - width / 2) + Math.abs(y - height / 2)) / 8,
		strength: 0.9
	})
} satisfies Record<string, Flow>;

export type PixelField = keyof typeof pixelFields;
