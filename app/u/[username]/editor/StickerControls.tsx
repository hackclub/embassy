import { newSticker } from '@/lib/profile/stickerMoves';
import {
  emojiPrefix,
  stickerMaxCount,
  stickers as catalogue,
  type StickerPlacement
} from '@/lib/profile/stickers';
import StickerArt from '../StickerArt';
import { buttonClass, headingClass } from './controls';
import EmojiPicker from './EmojiPicker';

export default function StickerControls({
  stickers,
  shipped,
  emojiSearch,
  onChange
}: {
  stickers: StickerPlacement[];
  shipped: number;
  emojiSearch: boolean;
  onChange: (stickers: StickerPlacement[], selected: number) => void;
}) {
  return (
    <>
      <h3 className={headingClass}>
        Stickers ({stickers.length}/{stickerMaxCount})
      </h3>
      <div className="grid grid-cols-5 gap-2">
        {catalogue.map((sticker) => (
          <button
            key={sticker.id}
            type="button"
            aria-label={
              shipped < sticker.earnedAt
                ? `${sticker.label}, unlocks at ${sticker.earnedAt} ships`
                : `Add ${sticker.label}`
            }
            title={shipped < sticker.earnedAt ? `${sticker.earnedAt} ships` : sticker.label}
            disabled={shipped < sticker.earnedAt || stickers.length >= stickerMaxCount}
            onClick={() =>
              onChange([...stickers, newSticker(sticker.id, stickers.length)], stickers.length)
            }
            className={`${buttonClass} aspect-square !px-1.5`}
          >
            <StickerArt id={sticker.id} />
          </button>
        ))}
      </div>
      {emojiSearch ? (
        <EmojiPicker
          full={stickers.length >= stickerMaxCount}
          onPick={(name) =>
            onChange(
              [...stickers, newSticker(`${emojiPrefix}${name}`, stickers.length)],
              stickers.length
            )
          }
        />
      ) : null}
      <p className="mt-2 text-xs">
        Drag them anywhere on the page. Pick one to resize, rotate or delete it, or use the arrow
        keys.
      </p>
    </>
  );
}
