'use client';

import { useEffect, useState } from 'react';
import { slickPanelClass, slickPillClass } from '../cardFinish';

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
		<section className={`${slickPanelClass} p-5`} aria-label="Your referral link">
			<h2 className="text-base font-medium leading-tight">Your referral link</h2>
			<p className="mt-1 text-sm text-govuk-text-muted">
				Send it to friends. When they sign up with it, they show up below.
			</p>
			<div className="mt-3 flex flex-wrap items-center gap-2">
				<input
					readOnly
					value={link}
					aria-label="Referral link"
					onFocus={(event) => event.currentTarget.select()}
					className="min-w-0 flex-1 rounded-lg border border-black/10 bg-black/[0.03] px-3 py-2 font-inconsolata text-sm dark:border-white/10 dark:bg-white/[0.05]"
				/>
				<button type="button" onClick={copyLink} className={slickPillClass}>
					{copied ? 'Copied!' : 'Copy link'}
				</button>
			</div>
			<p role="status" className="mt-2 min-h-5 text-xs text-govuk-text-muted">
				{copyFailed ? "Couldn't copy automatically. Select the link and copy it yourself." : ''}
			</p>
		</section>
	);
}
