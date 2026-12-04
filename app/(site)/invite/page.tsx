import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { fetchSlackDisplayName } from '@/lib/slack-avatar';
import { findReferrerByCode, referralCookieName } from '@/lib/referrals';

export const dynamic = 'force-dynamic';

export const metadata = {
	title: "You're invited",
	description: 'A friend invited you to Hack Club Embassy.',
	robots: { index: false }
};

export default async function InvitePage() {
	if ((await auth())?.user) redirect('/me');

	const referrer = await findReferrerByCode((await cookies()).get(referralCookieName)?.value);
	if (!referrer) redirect('/');
	const inviterName = (await fetchSlackDisplayName(referrer.slackId)) ?? 'A friend';

	return (
		<div className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col items-center justify-center px-4 py-16 text-center">
			<p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-red">
				You&apos;re invited
			</p>
			<h1 className="mt-2 font-pixel-hackers text-3xl text-govuk-black">
				{inviterName} invited you to Embassy
			</h1>
			<p className="mt-3 text-sm text-govuk-black">
				Build projects, track your hours with Hackatime, and earn stamps for the shop. Sign up with
				your Hack Club account to get started.
			</p>
			<Link
				href="/auth/signin?callbackUrl=/me"
				className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-govuk-green px-5 text-sm font-bold text-govuk-white hover:bg-govuk-green-dark"
			>
				Sign up with Hack Club
			</Link>
			<Link href="/" className="mt-4 text-sm text-govuk-black underline underline-offset-4">
				What is Embassy?
			</Link>
		</div>
	);
}
