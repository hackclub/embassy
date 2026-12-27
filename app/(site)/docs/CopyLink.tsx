'use client';

import { useEffect, useState } from 'react';
import { slickFocusClass } from '../me/cardFinish';
import look from './docs.module.css';

export default function CopyLink({ id, title }: { id: string; title: string }) {
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 1600);
		return () => clearTimeout(timer);
	}, [copied]);

	async function copy() {
		try {
			const { origin, pathname } = window.location;
			await navigator.clipboard.writeText(`${origin}${pathname}#${id}`);
			setCopied(true);
		} catch {
			// the click still puts the link in the address bar
		}
	}

	return (
		<a
			href={`#${id}`}
			onClick={() => void copy()}
			aria-label={`Copy the link to ${title}`}
			className={`${slickFocusClass} ${look.copyLink}`}
		>
			<span aria-hidden="true">#</span>
			<span role="status" className="ml-1.5 text-sm">
				{copied ? 'copied' : ''}
			</span>
		</a>
	);
}
