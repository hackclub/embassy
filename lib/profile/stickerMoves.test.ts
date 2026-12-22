import { describe, expect, it } from 'bun:test';
import { movedTo, newSticker, scaledTo, turned } from './stickerMoves';
import { stickerMaxCount, stickerRange, validateStickers } from './stickers';

describe('sticker moves', () => {
  const sticker = newSticker('heidi', 0);

  it('starts every new sticker somewhere that saves', () => {
    const all = Array.from({ length: stickerMaxCount }, (_, at) => newSticker('heidi', at));
    expect(validateStickers(all, 0).ok).toBe(true);
  });

  it('moves over the text and past the column', () => {
    expect(movedTo(sticker, 50, 50)).toMatchObject({ x: 50, y: 50 });
    expect(movedTo(sticker, -30, 130)).toMatchObject({ x: -30, y: 130 });
  });

  it('stops at the range the server takes', () => {
    expect(movedTo(sticker, -999, 999)).toMatchObject({
      x: stickerRange.x.min,
      y: stickerRange.y.max
    });
  });

  it('keeps rotation and size in range', () => {
    expect(turned({ ...sticker, rotate: 175 }, 15).rotate).toBe(-170);
    expect(turned(sticker, 12.6).rotate).toBe(13);
    expect(scaledTo(sticker, 5).scale).toBe(1.6);
    expect(scaledTo(sticker, 0).scale).toBe(0.6);
  });
});
