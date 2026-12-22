import type { ReferralEntry } from '@/lib/referrals';
import { slickPanelClass } from '../cardFinish';

const joinedFormat = new Intl.DateTimeFormat('en-GB', {
	day: 'numeric',
	month: 'short',
	year: 'numeric'
});

export type ReferredPerson = Pick<ReferralEntry, 'id' | 'kind' | 'joinedAt'> & { name: string };

export default function ReferralList({ people }: { people: ReferredPerson[] }) {
	const activeCount = people.filter((person) => person.kind === 'active').length;

	return (
		<section className="mt-14">
			<h2 className="text-2xl leading-tight font-medium">
				People you brought in{' '}
				<span className="whitespace-nowrap text-govuk-text-muted tabular-nums dark:text-white/55">
					{activeCount} active, {people.length - activeCount} passive
				</span>
			</h2>
			{people.length === 0 ? (
				<p className="mt-5 border-y border-black/10 py-5 text-govuk-text-muted dark:border-white/10 dark:text-white/65">
					Nobody yet. Send your link to a friend to get started.
				</p>
			) : (
				<ul
					role="list"
					className="mt-5 divide-y divide-black/10 border-y border-black/10 dark:divide-white/10 dark:border-white/10"
				>
					{people.map((person) => (
						<li key={person.id} className="flex items-center gap-3 py-4 sm:gap-5">
							<span className="min-w-0 flex-1 truncate text-lg font-medium">{person.name}</span>
							<span
								className={`${slickPanelClass} inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1 text-sm`}
							>
								<span
									aria-hidden="true"
									className={`size-2 rounded-full ${
										person.kind === 'active' ? 'bg-current' : 'border border-current opacity-60'
									}`}
								/>
								{person.kind === 'active' ? 'Active' : 'Passive'}
							</span>
							<time
								dateTime={person.joinedAt.toISOString()}
								className="shrink-0 text-right text-sm text-govuk-text-muted tabular-nums sm:w-24 dark:text-white/65"
							>
								{joinedFormat.format(person.joinedAt)}
							</time>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
