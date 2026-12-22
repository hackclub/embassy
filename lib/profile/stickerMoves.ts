import { stickerRange, type StickerPlacement } from './stickers';

const clamp = (value: number, { min, max }: { min: number; max: number }) =>
  Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;

export function movedTo(sticker: StickerPlacement, x: number, y: number): StickerPlacement {
  return { ...sticker, x: clamp(x, stickerRange.x), y: clamp(y, stickerRange.y) };
}

export function turned(sticker: StickerPlacement, degrees: number): StickerPlacement {
  const turn = Math.round(sticker.rotate + degrees);
  return { ...sticker, rotate: ((((turn + 180) % 360) + 360) % 360) - 180 };
}

export function scaledTo(sticker: StickerPlacement, scale: number): StickerPlacement {
  return { ...sticker, scale: clamp(scale, stickerRange.scale) };
}

export function newSticker(id: string, placed: number): StickerPlacement {
  // spread along the top of the banner
  return { sticker: id, x: 5 + ((placed * 9) % 90), y: 6, rotate: 0, scale: 1 };
}
