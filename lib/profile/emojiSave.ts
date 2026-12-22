import { prisma } from '../prisma';
import { visibleEmoji } from './emoji';
import { emojiNamesIn, stickerMaxCount, storedStickers, type StickerPlacement } from './stickers';

export async function emojiForSave(userId: string, input: unknown) {
  const profile = await prisma.makerProfile.findUnique({
    where: { userId },
    select: { stickers: true }
  });
  const names = new Set(emojiNamesIn(profile?.stickers));
  // stored names are asked about too, so a missing list is noticed when the input has none
  const visible = await visibleEmoji([...new Set([...names, ...emojiNamesIn(input)])]);
  if (visible) {
    return {
      allowed: new Set(visible.keys()),
      withKept: (stickers: StickerPlacement[]) => stickers
    };
  }
  // with no list the editor could not show saved emoji, so saving must not throw them away
  const kept = storedStickers(profile?.stickers, Number.MAX_SAFE_INTEGER, names).filter(
    ({ sticker }) => emojiNamesIn([{ sticker }]).length > 0
  );
  return {
    allowed: names,
    withKept: (stickers: StickerPlacement[]) =>
      [
        ...stickers.filter(({ sticker }) => emojiNamesIn([{ sticker }]).length === 0),
        ...kept
      ].slice(0, stickerMaxCount)
  };
}
