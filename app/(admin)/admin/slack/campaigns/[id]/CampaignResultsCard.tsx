import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { CampaignResults } from '@/lib/services/campaignResults.service';

export default function CampaignResultsCard({
	results,
	givesStamps
}: {
	results: CampaignResults;
	givesStamps: boolean;
}) {
	const rows: Array<[string, number]> = [
		['Got the message', results.sent],
		['Pressed a button', results.pressed],
		['Linked Hackatime', results.linkedHackatime],
		['Started a project', results.startedProject],
		['Shipped', results.shipped],
		['Turned DMs off', results.turnedOff]
	];
	if (givesStamps) {
		rows.push(['People given stamps', results.rewarded], ['Stamps given', results.stamps]);
	}
	return (
		<Card>
			<CardHeader>
				<CardTitle>Results</CardTitle>
			</CardHeader>
			<CardContent>
				<dl className="divide-y text-sm">
					{rows.map(([label, value]) => (
						<div key={label} className="flex justify-between gap-4 py-2">
							<dt>{label}</dt>
							<dd className="tabular-nums">{value.toLocaleString('en-US')}</dd>
						</div>
					))}
				</dl>
			</CardContent>
		</Card>
	);
}
