import { getCurrentUserWithRole } from '@/lib/org';
import { getBaseUrl } from '@/lib/base-url';
import { activeReferralMinHours, ensureReferralCode, listReferrals } from '@/lib/referrals';
import { slackNamesFor } from '../explore/slackAuthors';
import MeNav from '../MeNav';
import ReferralLink from './ReferralLink';
import ReferralList from './ReferralList';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Refer friends' };

export default async function ReferralsPage() {
	const user = await getCurrentUserWithRole();
	if (!user) return null;

	const [code, referrals] = await Promise.all([
		ensureReferralCode(user.id),
		listReferrals(user.id)
	]);
	const slackNames = await slackNamesFor(referrals.map((entry) => entry.slackId));
	const people = referrals.map((entry) => ({
		id: entry.id,
		name: (entry.slackId && slackNames.get(entry.slackId)) || 'a Hack Clubber',
		kind: entry.kind,
		joinedAt: entry.joinedAt
	}));

	return (
		<>
			<MeNav />

			<div className="max-w-3xl font-polysans">
				<h1 className="font-pixel-hackers noselect text-5xl leading-[0.9] sm:text-6xl">Refer friends</h1>
				<p className="mt-4 max-w-2xl text-lg leading-relaxed text-govuk-text-muted dark:text-white/65">
					Send your link to friends who like building things. Anyone who signs up through it shows
					up here as passive, and turns active once they ship a project with{' '}
					{activeReferralMinHours}h or more approved. Active referrals count toward stickers.
				</p>
				<ReferralLink link={`${getBaseUrl()}/r/${code}`} />
				<ReferralList people={people} />
			</div>
		</>
	);
}
