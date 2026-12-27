'use client';

import Link from 'next/link';
import social from '../../u/[username]/socialButton.module.css';
import PixelPhoto from '../start/practice/PixelPhoto';
import { useRealLook } from '../start/practice/useRealLook';
import look from './docs.module.css';

export function DocCard({ href, title, picture }: { href: string; title: string; picture: string }) {
	const { real, pointer, handlers } = useRealLook();
	return (
		<Link href={href} {...handlers} className={`${social.control} ${look.card}`}>
			<PixelPhoto src={picture} real={real} pointer={pointer} className={look.cardPicture} />
			<span className="text-center font-pixel-hackers text-2xl leading-none font-normal">{title}</span>
		</Link>
	);
}

export function DocTop({ picture }: { picture: string }) {
	const { real, pointer, handlers } = useRealLook();
	return (
		<div aria-hidden="true" {...handlers} className={`${social.control} ${look.top}`}>
			<PixelPhoto src={picture} real={real} pointer={pointer} className={look.topPicture} />
		</div>
	);
}
