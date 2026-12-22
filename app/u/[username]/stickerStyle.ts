import type { StickerPlacement } from '@/lib/profile/stickers';

// percentages are of the content column, cqw is the page: a margin sticker stays on a narrow screen
export function stickerStyle({ x, y, rotate, scale }: StickerPlacement) {
  return {
    left: `clamp(calc(50% - 50cqw + 1.5rem), ${x}%, calc(50% + 50cqw - 1.5rem))`,
    top: `clamp(-3.5rem, ${y}%, calc(100% + 1.5rem))`,
    width: `calc(max(3rem, 6%) * ${scale})`,
    transform: `translate(-50%, -50%) rotate(${rotate}deg)`
  };
}
