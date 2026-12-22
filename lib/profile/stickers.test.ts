import { describe, expect, it } from 'bun:test';
import { stickerMaxCount, stickerRange, storedStickers, validateStickers } from './stickers';

const free = { sticker: 'heidi', x: 5, y: 5, rotate: 0, scale: 1 };

describe('stickers', () => {
  it('accepts a sticker anywhere, rounds it and drops extra keys', () => {
    expect(validateStickers([{ ...free, x: -20.12345, y: 150, note: 'extra' }], 0)).toEqual({
      ok: true,
      value: [{ ...free, x: -20.12, y: 150 }]
    });
  });

  it('refuses unknown, unearned, out of range and too many', () => {
    for (const bad of [
      { ...free, sticker: 'nope' },
      { ...free, sticker: 'passport' },
      { ...free, x: stickerRange.x.max + 1 },
      { ...free, y: stickerRange.y.min - 1 },
      { ...free, rotate: 181 },
      { ...free, rotate: 1.5 },
      { ...free, scale: 2 },
      { ...free, y: Number.NaN },
      { ...free, x: '5' }
    ]) {
      expect(validateStickers([bad], 0).ok).toBe(false);
    }
    expect(validateStickers([{ ...free, sticker: 'passport' }], 1).ok).toBe(true);
    expect(validateStickers(Array(stickerMaxCount + 1).fill(free), 0).ok).toBe(false);
    expect(validateStickers('heidi', 0).ok).toBe(false);
  });

  it('drops removed stickers without an error, on save and on read', () => {
    const removed = ['heart', 'star', 'bolt'].map((sticker) => ({ ...free, sticker }));
    expect(validateStickers([...removed, free], 0)).toEqual({ ok: true, value: [free] });
    expect(storedStickers([...removed, free], 0)).toEqual([free]);
  });

  it('leaves out what was saved but no longer passes', () => {
    const stored = [free, { ...free, sticker: 'passport' }, 'junk'];
    expect(storedStickers(stored, 0)).toEqual([free]);
    expect(storedStickers(null, 0)).toEqual([]);
  });
});
