'use client';

import { useActionState, useState } from 'react';
import { decideJournalReviewAction } from '@/app/actions/admin-projects';
import type { AdminFormState } from '@/app/actions/admin';
import { deflationTolerance } from '@/lib/journalReview';
import Field from '@/components/console/field';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useKeptForm } from '@/components/console/useKeptForm';

type DecisionKind = 'approve' | 'changes' | 'reject';

const decisions: { kind: DecisionKind; label: string; submit: string }[] = [
	{ kind: 'approve', label: 'Approve', submit: 'Approve and pay' },
	{ kind: 'changes', label: 'Request changes', submit: 'Request changes' },
	{ kind: 'reject', label: 'Reject', submit: 'Reject' }
];

export default function JournalDecisionForm({
	submissionId,
	claimedHours,
	creditsPerHour,
	reviewOn,
	teammates
}: {
	submissionId: string;
	claimedHours: number;
	creditsPerHour: number;
	reviewOn: boolean;
	teammates: { id: string; name: string }[];
}) {
	const [state, action, pending] = useActionState<AdminFormState, FormData>(
		decideJournalReviewAction,
		undefined
	);
	const [kind, setKind] = useState<DecisionKind>('approve');
	const [hours, setHours] = useState(String(claimedHours));

	const approvedHours = Number(hours);
	const validHours = Number.isFinite(approvedHours) && approvedHours > 0;
	const deflated = validHours && claimedHours - approvedHours >= deflationTolerance;
	const overClaim = validHours && approvedHours > claimedHours;
	const chosen = decisions.find((decision) => decision.kind === kind)!;
	const blocked = !reviewOn || (kind === 'approve' && (!validHours || overClaim));

	const form = useKeptForm(action);

	return (
		<form {...form} className="space-y-4">
			<input type="hidden" name="submissionId" value={submissionId} />
			<input type="hidden" name="decision" value={kind} />

			<div role="radiogroup" aria-label="Decision" className="grid grid-cols-3 gap-2">
				{decisions.map((decision) => (
					<Button
						key={decision.kind}
						type="button"
						role="radio"
						aria-checked={kind === decision.kind}
						variant={kind === decision.kind ? 'default' : 'outline'}
						onClick={() => setKind(decision.kind)}
					>
						{decision.label}
					</Button>
				))}
			</div>

			{kind === 'approve' ? (
				<>
					<Field
						label="Hours approved"
						htmlFor="approvedHours"
						description={
							overClaim
								? `The maker reported ${claimedHours}h. You cannot approve more than that.`
								: validHours
									? `${claimedHours}h reported. This pays ${Math.floor(approvedHours * creditsPerHour)} credits straight away.`
									: `${claimedHours}h reported.`
						}
					>
						<Input
							id="approvedHours"
							name="approvedHours"
							type="number"
							inputMode="decimal"
							min="0.01"
							max={claimedHours}
							step="0.01"
							required
							value={hours}
							onChange={(event) => setHours(event.target.value)}
							aria-invalid={overClaim || !validHours}
						/>
					</Field>

					{deflated && (
						<Field
							label="Why fewer hours"
							htmlFor="deflationReason"
							description="Kept on the record and sent to Unified with the approval."
						>
							<Textarea id="deflationReason" name="deflationReason" rows={3} required maxLength={2000} />
						</Field>
					)}

					<Field
						label="Hours reasoning"
						htmlFor="hoursReasoning"
						description="How the journal, the repo and the photos support the hours you approved."
					>
						<Textarea id="hoursReasoning" name="hoursReasoning" rows={4} required maxLength={2000} />
					</Field>

					<Field
						label="What was built"
						htmlFor="technicalFeatures"
						description="The hardware and firmware that actually exists, in your own words."
					>
						<Textarea
							id="technicalFeatures"
							name="technicalFeatures"
							rows={4}
							required
							maxLength={2000}
						/>
					</Field>

					<label className="flex items-start gap-2 text-sm">
						<input type="checkbox" name="validZine" className="mt-0.5 size-4 accent-govuk-black" />
						<span>
							Valid zine
							<span className="block text-xs text-muted-foreground">
								Only tick if the project has a valid, good zine. Pays the zine rate.
							</span>
						</span>
					</label>

					{teammates.length > 0 && (
						<fieldset className="space-y-2 border-t border-govuk-border pt-3">
							<legend className="text-sm font-medium">Teammate hours</legend>
							<p className="text-xs text-muted-foreground">
								Each teammate is paid for their own share. Leave a teammate at 0 to pay them nothing.
							</p>
							{teammates.map((teammate) => (
								<Field key={teammate.id} label={teammate.name} htmlFor={`teammate-${teammate.id}`}>
									<Input
										id={`teammate-${teammate.id}`}
										name={`teammateHours.${teammate.id}`}
										type="number"
										inputMode="decimal"
										min="0"
										max={claimedHours}
										step="0.01"
										defaultValue="0"
									/>
								</Field>
							))}
						</fieldset>
					)}
				</>
			) : null}

			<Field
				label="Note to the maker"
				htmlFor="noteToMaker"
				optional={kind === 'approve'}
				description={
					kind === 'approve'
						? 'Shown to the maker with the approval.'
						: 'Shown to the maker straight away. Say exactly what to fix.'
				}
			>
				<Textarea
					id="noteToMaker"
					name="noteToMaker"
					rows={4}
					maxLength={1800}
					required={kind !== 'approve'}
				/>
			</Field>

			{!reviewOn && (
				<p className="text-sm text-destructive">
					Journal review is off (FEATURE_JOURNAL_REVIEW), so this ship belongs to Ari and cannot be
					decided here.
				</p>
			)}

			<Button
				type="submit"
				className="w-full"
				variant={kind === 'reject' ? 'destructive' : 'default'}
				disabled={pending || blocked}
			>
				{pending ? 'Saving…' : chosen.submit}
			</Button>
			<FormAlerts error={state?.error} ok={state?.ok} />
		</form>
	);
}
