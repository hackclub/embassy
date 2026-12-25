'use client';

import { useState } from 'react';
import { setFollowAction } from '@/app/actions/profileSocial';
import { buttonClass } from '@/app/u/[username]/surfaces';
import LeaderboardAvatar from '../leaderboard/LeaderboardAvatar';
import MakerLink from '../MakerLink';

function Suggestion({ username }: { username: string }) {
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
		<li className="flex min-w-0 flex-col items-center gap-2">
			<MakerLink handle={username} className="flex max-w-full flex-col items-center gap-1.5">
				<LeaderboardAvatar name={username} src={`/u/${username}/avatar`} sizeClass="size-12" />
				<span className="max-w-full truncate text-sm font-medium">{username}</span>
			</MakerLink>
			<button
				type="button"
				aria-pressed={followed}
				disabled={pending}
				onClick={toggle}
				className={`${buttonClass} ${followed ? '!bg-black/10 dark:!bg-white/15' : ''}`}
			>
				{followed ? 'Following' : 'Follow'}
			</button>
			<p role="alert" className="text-center text-xs text-[#a12622] empty:hidden dark:text-red-400">
				{error}
			</p>
		</li>
	);
}

export default function MakerSuggestions({ usernames }: { usernames: string[] }) {
	// kept from the first visit: a follow refreshes the page, which must not move the row
	const [shown] = useState(usernames);
	if (shown.length === 0) return null;
	return (
		<section className="mb-8 font-polysans text-govuk-black dark:text-white">
			<h2 className="mb-4 font-inconsolata text-xs tracking-[0.08em] text-govuk-text-muted uppercase">
				Makers to follow
			</h2>
			<ul className="grid grid-cols-3 items-start gap-3 sm:grid-cols-6">
				{shown.map((username) => (
					<Suggestion key={username} username={username} />
				))}
			</ul>
		</section>
	);
}
