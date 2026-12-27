import Link from 'next/link';
import { buttonClass } from '../surfaces';

export default function PageLinks({
	username,
	page,
	pages
}: {
	username: string;
	page: number;
	pages: number;
}) {
	if (pages === 1) return null;
	const link = (to: number, label: string, arrow: string) =>
		to < 1 || to > pages ? (
			<span aria-hidden="true" className={`${buttonClass} opacity-40`}>
				{arrow}
			</span>
		) : (
			<Link
				href={`/u/${username}?guestbook=${to}`}
				prefetch={false}
				scroll={false}
				rel="nofollow"
				aria-label={label}
				className={buttonClass}
			>
				{arrow}
			</Link>
		);
	return (
		<>
			{link(page - 1, 'Newer stickers', '←')}
			<span aria-live="polite">
				{page} / {pages}
			</span>
			{link(page + 1, 'Older stickers', '→')}
		</>
	);
}
