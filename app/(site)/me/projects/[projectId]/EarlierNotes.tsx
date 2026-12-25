import type { EarlierNote } from './loadEarlierNotes';

const dateFormat = new Intl.DateTimeFormat('en-GB', {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
	timeZone: 'UTC'
});

export default function EarlierNotes({ notes }: { notes: EarlierNote[] }) {
	if (notes.length === 0) return null;
	return (
		<details className="mb-5 border-y-2 border-black/10 text-sm dark:border-white/10">
			<summary className="cursor-pointer py-3 text-govuk-text-muted focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue">
				earlier notes
			</summary>
			<ul className="space-y-3 pb-3">
				{notes.map((row) => (
					<li key={row.id}>
						<time dateTime={row.date.toISOString()} className="text-xs text-govuk-text-muted">
							{dateFormat.format(row.date)}
						</time>
						<p className="whitespace-pre-line break-words">{row.note}</p>
					</li>
				))}
			</ul>
		</details>
	);
}
