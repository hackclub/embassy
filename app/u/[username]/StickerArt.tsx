import { emojiPicturePath } from '@/lib/profile/emojiPaths';
import { emojiNameOf, stickers } from '@/lib/profile/stickers';

const artClass = 'pointer-events-none block aspect-square w-full object-contain';

export default function StickerArt({ id }: { id: string }) {
  const emojiName = emojiNameOf(id);
  if (emojiName) {
    return (
      <picture>
        <source
          media="(prefers-reduced-motion: reduce)"
          srcSet={emojiPicturePath(emojiName, true)}
        />
        <img src={emojiPicturePath(emojiName)} alt="" draggable={false} className={artClass} />
      </picture>
    );
  }
  const art = stickers.find((sticker) => sticker.id === id)?.art;
  if (!art) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={art.src}
      alt=""
      draggable={false}
      className={artClass}
    />
  );
}
