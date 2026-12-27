import { describe, expect, it } from 'bun:test';
import { turnTimes } from './resolve';

const picture = { columns: 40, rows: 20, solid: Array.from({ length: 800 }, () => true) };

describe('turnTimes', () => {
	it('turns every block after the start and by the end', () => {
		const times = [...turnTimes(picture, { x: 5, y: 5 })];
		expect(Math.min(...times)).toBeGreaterThan(0);
		expect(Math.max(...times)).toBeLessThanOrEqual(1);
	});

	it('starts where the pointer is', () => {
		const times = turnTimes(picture, { x: 0, y: 10 });
		const half = (from: number) => {
			const part = [...times].filter((_, index) => Math.floor((index % 40) / 20) === from);
			return part.reduce((sum, each) => sum + each, 0) / part.length;
		};
		expect(half(0)).toBeLessThan(half(1));
	});
});
