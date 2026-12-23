import Section from '@/components/console/section';
import type { UnclearJournal } from '@/lib/unclearJournals';

export default function UnclearJournals({
	journals,
	slackNames
}: {
	journals: UnclearJournal[];
	slackNames: Map<string, string>;
}) {
	if (journals.length === 0) return null;
	return (
		<Section
			title="Unclear journal entries"
			description="These makers can't ship until an organizer has looked at their old journal entries. Some may already be counted on an earlier ship."
		>
			<ul className="divide-y" role="list">
				{journals.map((journal) => (
					<li key={`${journal.userId} ${journal.projectId}`} className="py-3 first:pt-0 last:pb-0">
						<a
							href={`?projectId=${encodeURIComponent(journal.projectId)}`}
							className="font-medium underline underline-offset-4 wrap-anywhere hover:no-underline"
						>
							{journal.title}
						</a>
						<p className="text-sm text-muted-foreground">
							{(journal.makerSlackId && slackNames.get(journal.makerSlackId)) || 'unnamed maker'},{' '}
							{journal.entries} unclear {journal.entries === 1 ? 'entry' : 'entries'}, the oldest from{' '}
							{journal.since.slice(0, 10)}
						</p>
					</li>
				))}
			</ul>
		</Section>
	);
}
