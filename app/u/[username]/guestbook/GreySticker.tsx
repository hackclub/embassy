'use client';

import PixelPhoto from '@/app/(site)/start/practice/PixelPhoto';
import { useRealLook } from '@/app/(site)/start/practice/useRealLook';
import { guestbookArt, type GuestbookArtId } from '@/lib/profile/guestbookArt';
import styles from './guestbook.module.css';

// only decoration: the button beside the heading does the same for the keyboard
export default function GreySticker({
	art,
	className,
	style,
	onPick
}: {
	art: GuestbookArtId;
	className: string;
	style: React.CSSProperties;
	onPick?: () => void;
}) {
	const { real, pointer, handlers } = useRealLook();
	return (
		<span
			aria-hidden="true"
			{...handlers}
			onClick={onPick}
			style={style}
			className={`${styles.spot} ${className} ${onPick ? 'cursor-pointer' : ''}`}
		>
			<PixelPhoto
				src={guestbookArt[art].src}
				real={real}
				pointer={pointer}
				block={2}
				className="size-full opacity-60 hover:opacity-100 dark:opacity-100"
			/>
		</span>
	);
}
