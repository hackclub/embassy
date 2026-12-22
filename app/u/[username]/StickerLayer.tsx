import type { StickerPlacement } from '@/lib/profile/stickers';
import styles from './decor.module.css';
import StickerArt from './StickerArt';
import { stickerStyle } from './stickerStyle';

export default function StickerLayer({ stickers }: { stickers: StickerPlacement[] }) {
  return (
    <div aria-hidden="true" className={styles.layer}>
      {stickers.map((placement, index) => (
        <span key={index} className="absolute" style={stickerStyle(placement)}>
          <StickerArt id={placement.sticker} />
        </span>
      ))}
    </div>
  );
}
