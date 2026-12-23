import type { HeldShip } from '@/lib/heldShipTypes';
import Section from '@/components/console/section';
import { PayHeldShipForm } from './PayHeldShipForm';

function hoursText(hours: number | null): string {
	return hours === null ? 'unknown hours' : `${Math.round(hours * 100) / 100}h`;
}

export default function HeldShips({
	ships,
	slackNames
}: {
	ships: HeldShip[];
	slackNames: Map<string, string>;
}) {
	const makerLabel = (slackId: string | null) =>
		(slackId && slackNames.get(slackId)) || 'unnamed maker';

	return (
		<Section
			title="Held ships"
			description="Approved in review, but not paid until an admin decides."
		>
			{ships.length === 0 ? (
				<p className="text-sm text-muted-foreground">Nothing is held.</p>
			) : (
				<ul className="divide-y" role="list">
					{ships.map((ship) => (
						<li key={ship.submissionId} className="space-y-3 py-4 first:pt-0 last:pb-0">
							<div>
								<p className="font-medium wrap-anywhere">{ship.title}</p>
								<p className="text-sm text-muted-foreground">
									{makerLabel(ship.makerSlackId)}, shipped {ship.shippedAt.slice(0, 10)}
								</p>
								<p className="font-mono text-xs text-muted-foreground">{ship.submissionId}</p>
							</div>
							<p className="text-sm wrap-anywhere">{ship.reason}</p>
							{ship.lookupNote && (
								<p className="text-sm text-muted-foreground wrap-anywhere">{ship.lookupNote}</p>
							)}
							{ship.others.length > 0 && (
								<div className="text-sm">
									<p className="font-medium">Overlaps with</p>
									<ul className="mt-1 space-y-1" role="list">
										{ship.others.map((other) => (
											<li key={other.id} className="wrap-anywhere">
												{other.title} by {makerLabel(other.makerSlackId)},{' '}
												{other.shippedAt.slice(0, 10)}, {hoursText(other.hours)},{' '}
												{other.status.toLowerCase()}{' '}
												<span className="font-mono text-xs text-muted-foreground">{other.id}</span>
											</li>
										))}
									</ul>
								</div>
							)}
							{ship.typedHours !== null && (
								<p className="text-sm">
									The maker typed {hoursText(ship.typedHours)}.
									{ship.paidHours !== null &&
										` Earlier ships were paid ${hoursText(ship.paidHours)}.`}
								</p>
							)}
							{ship.ownHours !== null && (
								<p className="text-sm">
									This ship has {hoursText(ship.ownHours)}.
									{!!ship.paidHours &&
										` ${hoursText(ship.paidHours)} timed another way was already paid.`}
								</p>
							)}
							{ship.canPay && (
								<PayHeldShipForm
									submissionId={ship.submissionId}
									suggestedHours={ship.suggestedHours}
									mostHours={ship.mostHours}
									approvedHours={ship.approvedHours}
								/>
							)}
						</li>
					))}
				</ul>
			)}
		</Section>
	);
}
