import { getCurrentUserWithRole } from '@/lib/org';
import { getBaseUrl } from '@/lib/base-url';
import { avatarProxyUrl, resolveAvatarSource } from '@/lib/avatar';
import {
	activeReferralMinHours,
	ensureReferralCode,
	listReferrals,
	type ReferralEntry
} from '@/lib/referrals';
import { slackNamesFor } from '../explore/slackAuthors';
import LeaderboardAvatar from '../leaderboard/LeaderboardAvatar';
import MeHeader from '../MeHeader';
import MeNav from '../MeNav';
import { slickPanelClass, slickPillClass } from '../cardFinish';
import ReferralLink from './ReferralLink';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Referrals' };

const joinedFormat = new Intl.DateTimeFormat('en-US', {
	year: 'numeric',
	month: 'short',
	day: 'numeric'
});

function ReferralRow({ entry, name }: { entry: ReferralEntry; name: string }) {
	const avatarSource = resolveAvatarSource(entry);
	return (
		<li className={`${slickPanelClass} flex items-center gap-3 px-4 py-3`}>
			<LeaderboardAvatar
				name={name}
				src={avatarSource ? avatarProxyUrl(entry.slackId ?? entry.userId, avatarSource) : null}
			/>
			<span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
			<span className="shrink-0 text-xs tabular-nums text-govuk-text-muted">
				joined {joinedFormat.format(entry.joinedAt)}
			</span>
		</li>
	);
}

function ReferralList({
	title,
	hint,
	empty,
	entries,
	slackNames
}: {
	title: string;
	hint: string;
	empty: string;
	entries: ReferralEntry[];
	slackNames: Map<string, string>;
}) {
	return (
		<section aria-label={`${title} referrals`}>
			<div className="mb-2 flex items-baseline justify-between gap-3">
				<h2 className="text-base font-medium leading-tight">
					{title} <span className="tabular-nums text-govuk-text-muted">{entries.length}</span>
				</h2>
				<span className="text-xs text-govuk-text-muted">{hint}</span>
			</div>
			{entries.length === 0 ? (
				<p className={`${slickPanelClass} px-4 py-3 text-sm text-govuk-text-muted`}>{empty}</p>
			) : (
				<ul role="list" className="flex list-none flex-col gap-2">
					{entries.map((entry) => (
						<ReferralRow
							key={entry.id}
							entry={entry}
							name={(entry.slackId && slackNames.get(entry.slackId)) || 'a Hack Clubber'}
						/>
					))}
				</ul>
			)}
		</section>
	);
}

export default async function ReferralsPage() {
	const user = await getCurrentUserWithRole();
	if (!user) return null;

	const [code, referrals] = await Promise.all([
		ensureReferralCode(user.id),
		listReferrals(user.id)
	]);
	const slackNames = await slackNamesFor(referrals.map((entry) => entry.slackId));
	const active = referrals.filter((entry) => entry.kind === 'active');
	const passive = referrals.filter((entry) => entry.kind === 'passive');

	return (
		<>
			<MeHeader title="Referrals" subtitle="bring your friends to Embassy" />
			<MeNav />

			<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
				<div className="flex flex-col gap-6">
					<ReferralLink link={`${getBaseUrl()}/r/${code}`} />
					<ReferralList
						title="Active"
						hint={`shipped a ${activeReferralMinHours}h+ project`}
						empty="No active referrals yet. They turn active once a friend ships an approved project."
						entries={active}
						slackNames={slackNames}
					/>
					<ReferralList
						title="Passive"
						hint="signed up, not shipped yet"
						empty="Nobody has signed up with your link yet."
						entries={passive}
						slackNames={slackNames}
					/>
				</div>

				<aside className={`${slickPanelClass} p-5`}>
					<span className={`${slickPillClass} inline-block`}>how it works</span>
					<ol className="mt-3 flex list-decimal flex-col gap-2 pl-4 text-sm">
						<li>Share your link. Friends who sign up with it count as passive referrals.</li>
						<li>
							Once a friend ships a project with {activeReferralMinHours}h or more approved, they
							become an active referral.
						</li>
						<li>Active referrals are the ones that count toward stickers.</li>
					</ol>
				</aside>
			</div>
		</>
	);
}
