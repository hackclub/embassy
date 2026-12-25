import { describe, expect, it } from 'bun:test';
import { pixelFields, type PixelField } from './pixelFields';
import { awayFromText } from './textLines';

const cards = [
	[875, 90],
	[284, 240],
	[220, 354],
	[358, 170]
] as const;

describe('card patterns', () => {
	it('stay between nothing and full strength on every card size', () => {
		for (const field of Object.keys(pixelFields) as PixelField[]) {
			for (const [width, height] of cards) {
				for (let x = 3; x < width; x += 24) {
					for (let y = 3; y < height; y += 24) {
						const { phase, strength } = pixelFields[field](x, y, width, height);
						expect(Number.isFinite(phase)).toBe(true);
						expect(strength).toBeGreaterThanOrEqual(0);
						expect(strength).toBeLessThanOrEqual(1);
					}
				}
			}
		}
	});

	it('closes the rays around the dinosaur without a seam', () => {
		const above = pixelFields.rays(400, 44.999, 875, 90).phase;
		const below = pixelFields.rays(400, 45.001, 875, 90).phase;
		expect(Math.cos(above)).toBeCloseTo(Math.cos(below), 3);
	});
});

describe('keeping off the words', () => {
	const line = { left: 20, right: 120, top: 10, bottom: 30 } as DOMRect;

	it('leaves the words and their edge empty', () => {
		expect(awayFromText([line], 60, 20)).toBe(0);
		expect(awayFromText([line], 130, 20)).toBe(0);
	});

	it('shows in full further away, and everywhere on a card without words', () => {
		expect(awayFromText([line], 160, 20)).toBe(1);
		expect(awayFromText([], 60, 20)).toBe(1);
	});
});
