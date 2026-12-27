import { describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkPlacement, guestbookArt, openPlace, placedAt } from './guestbookArt';

describe('guestbook art', () => {
	it('is a real file for every sticker', () => {
		for (const { src } of Object.values(guestbookArt)) {
			expect(existsSync(join(import.meta.dir, '../../public', src))).toBe(true);
		}
	});

	it('keeps a dragged sticker on the wall', () => {
		const sticker = { art: 'stamp', x: 50, y: 50 } as const;
		expect(placedAt(sticker, -40, 900)).toEqual({ art: 'stamp', x: 0, y: 100 });
		expect(checkPlacement(placedAt(sticker, 33.3333, 12.3456))).toEqual({
			art: 'stamp',
			x: 33.33,
			y: 12.35
		});
	});

	it('offers a place away from the others', () => {
		const taken = [
			{ x: 10, y: 50 },
			{ x: 20, y: 50 }
		];
		expect(openPlace(taken).x).toBeGreaterThan(80);
	});
});
