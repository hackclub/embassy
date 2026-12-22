'use client';

import { useEffect, useState } from 'react';
import { slickFocusClass, slickPanelClass, slickSolidClass } from '../cardFinish';

export default function ReferralLink({ link }: { link: string }) {
	const [copied, setCopied] = useState(false);
	const [copyFailed, setCopyFailed] = useState(false);

	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 1500);
		return () => clearTimeout(timer);
	}, [copied]);

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(link);
			setCopyFailed(false);
			setCopied(true);
		} catch {
			setCopyFailed(true);
		}
	}

	return (
		<section className="mt-10" aria-label="Your referral link">
			<div
				className={`${slickPanelClass} flex items-center gap-2 rounded-full p-2 pl-6 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-current`}
			>
				<input
					readOnly
					value={link}
					aria-label="Referral link"
					onFocus={(event) => event.currentTarget.select()}
					className="min-w-0 flex-1 truncate bg-transparent text-lg outline-none"
				/>
				<button
					type="button"
					onClick={copyLink}
					className={`${slickSolidClass} ${slickFocusClass} min-h-12 shrink-0 cursor-pointer rounded-full px-6 font-medium`}
				>
					{copied ? 'Copied!' : 'Copy link'}
				</button>
			</div>
			<p role="status" className="px-6 text-sm text-govuk-text-muted dark:text-white/65">
				{copyFailed ? "Couldn't copy automatically. Select the link and copy it yourself." : ''}
			</p>
		</section>
	);
}
