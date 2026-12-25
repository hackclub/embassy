'use client';

import { useState } from 'react';
import { setFollowAction } from '@/app/actions/profileSocial';
import BannerCanvas from '@/app/components/pixel/BannerCanvas';
import { accentRamps, accentSwatches } from '@/app/u/[username]/accentStyles';
import ProfilePicture from '@/app/u/[username]/ProfilePicture';
import { buttonClass, panelClass } from '@/app/u/[username]/surfaces';
import type { SuggestedMaker } from '@/lib/profile/suggestedMakers';
import MakerLink from '../MakerLink';

function Suggestion({ username, accent, banner, ship }: SuggestedMaker) {
	const [followed, setFollowed] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState('');

	async function toggle() {
		const wanted = !followed;
		setFollowed(wanted);
		setPending(true);
		setError('');
		const result = await setFollowAction(username, wanted).catch(() => ({
			error: 'That did not work. Try again.'
		}));
		if (result.error) {
			setFollowed(!wanted);
			setError(result.error);
		}
		setPending(false);
	}

	return (
		<li className={`${panelClass} relative flex min-w-0 flex-col overflow-hidden`}>
			<div className="h-16 sm:h-20">
				<BannerCanvas banner={banner} ramp={accentRamps[accent]} seedText={username} />
			</div>
			<div className="flex flex-1 flex-wrap items-end gap-x-3 gap-y-2 px-3 pb-3 sm:px-4 sm:pb-4">
				<ProfilePicture
					url={`/u/${username}/avatar`}
					letter={username.charAt(0).toUpperCase()}
					accentClass={accentSwatches[accent]}
					small
				/>
				<div className="min-w-0 flex-1 basis-24">
					<MakerLink
						handle={username}
						className="block truncate font-bold after:absolute after:inset-0 after:content-['']"
					>
						{username}
					</MakerLink>
					<p className="truncate text-sm text-govuk-text-muted">{ship}</p>
				</div>
				<button
					type="button"
					aria-pressed={followed}
					aria-label={`Follow ${username}`}
					disabled={pending}
					onClick={toggle}
					className={`${buttonClass} relative z-10 max-sm:w-full ${followed ? '!bg-black/10 dark:!bg-white/15' : ''}`}
				>
					{followed ? 'Following' : 'Follow'}
				</button>
				<p role="alert" className="w-full text-xs text-[#a12622] empty:hidden dark:text-red-400">
					{error}
				</p>
			</div>
		</li>
	);
}

export default function MakerSuggestions({ makers }: { makers: SuggestedMaker[] }) {
	// kept from the first visit: a follow refreshes the page, which must not move the cards
	const [shown] = useState(makers);
	if (shown.length === 0) return null;
	return (
		<section className="mb-8 font-polysans text-govuk-black dark:text-white">
			<h2 className="mb-4 font-inconsolata text-xs tracking-[0.08em] text-govuk-text-muted uppercase">
				Makers to follow
			</h2>
			{/* two columns on a phone, where an odd last card would leave a hole */}
			<ul className="grid grid-cols-2 gap-3 md:grid-cols-3 max-md:[&>li:last-child:nth-child(odd):not(:first-child)]:hidden">
				{shown.map((maker) => (
					<Suggestion key={maker.username} {...maker} />
				))}
			</ul>
		</section>
	);
}
