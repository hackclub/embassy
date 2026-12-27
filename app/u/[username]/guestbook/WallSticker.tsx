'use client';

import Link from 'next/link';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import type { GuestbookSticker } from '@/lib/profile/guestbook';
import { guestbookArt, type GuestbookArtId } from '@/lib/profile/guestbookArt';
import styles from './guestbook.module.css';

export function spotOf({ x, y }: { x: number; y: number }) {
	return { '--across': x, '--down': y } as React.CSSProperties;
}

export function edgeClass(x: number): string {
	if (x < 12) return styles.atStart!;
	return x > 88 ? styles.atEnd! : '';
}

export function StickerPicture({ art }: { art: GuestbookArtId }) {
	return (
		// eslint-disable-next-line @next/next/no-img-element
		<img
			src={guestbookArt[art].src}
			alt=""
			draggable={false}
			className="pointer-events-none size-full object-contain"
		/>
	);
}

export default function WallSticker({
	sticker,
	removing,
	asked,
	disabled,
	onAsk,
	onRemove
}: {
	sticker: GuestbookSticker;
	removing: boolean;
	asked: boolean;
	disabled: boolean;
	onAsk: (stickerId: string) => void;
	onRemove: (stickerId: string) => void;
}) {
	const { art, from, id, x } = sticker;
	const title = `${guestbookArt[art].label} from ${from ?? 'a maker'}`;
	const shared = {
		style: spotOf(sticker),
		className: `${styles.spot} ${edgeClass(x)} ${slickFocusClass}`
	};
	const name = asked ? `${from ? `${from}, ` : ''}remove?` : from;
	const inside = (
		<>
			<StickerPicture art={art} />
			{name ? (
				<span aria-hidden="true" className={`${styles.name} ${asked ? styles.asked : ''}`}>
					{name}
				</span>
			) : null}
		</>
	);
	if (removing && id) {
		return (
			<button
				type="button"
				{...shared}
				aria-label={asked ? `Press again to remove ${title}` : `Remove ${title}`}
				disabled={disabled}
				onClick={() => (asked ? onRemove(id) : onAsk(id))}
			>
				{inside}
				<span
					aria-hidden="true"
					className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full border border-black/20 bg-[#fff] text-base leading-none text-[#111]"
				>
					&#215;
				</span>
			</button>
		);
	}
	if (from) {
		return (
			<Link href={`/u/${from}`} prefetch={false} rel="nofollow" {...shared} aria-label={title}>
				{inside}
			</Link>
		);
	}
	return (
		<span {...shared} role="img" aria-label={title}>
			{inside}
		</span>
	);
}
