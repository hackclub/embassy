'use client';

import {
	guestbookArt,
	guestbookArtIds,
	type GuestbookArtId
} from '@/lib/profile/guestbookArt';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import { StickerPicture } from './WallSticker';

export default function StickerTray({
	chosen,
	onChoose
}: {
	chosen: GuestbookArtId;
	onChoose: (art: GuestbookArtId) => void;
}) {
	return (
		<ul role="list" aria-label="Stickers" className="flex flex-wrap gap-2">
			{guestbookArtIds.map((art) => (
				<li key={art}>
					<button
						type="button"
						aria-label={guestbookArt[art].label}
						aria-pressed={chosen === art}
						onClick={() => onChoose(art)}
						className={`block size-12 cursor-pointer rounded-lg p-1.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.07] ${slickFocusClass} ${chosen === art ? 'outline-2 -outline-offset-2 outline-current' : ''}`}
					>
						<StickerPicture art={art} />
					</button>
				</li>
			))}
		</ul>
	);
}
