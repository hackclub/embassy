'use client';

import { useActionState, useState } from 'react';
import type { AdminFormState } from '@/app/actions/admin';
import { payHeldShipAction } from '@/app/actions/heldShips';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { roundHours } from '@/lib/hoursHold';

export function PayHeldShipForm({
	submissionId,
	suggestedHours,
	mostHours,
	approvedHours
}: {
	submissionId: string;
	suggestedHours: number | null;
	mostHours: number | null;
	approvedHours: number | null;
}) {
	const [state, formAction, pending] = useActionState<AdminFormState, FormData>(
		payHeldShipAction,
		undefined
	);

	// the fields restart when the number changes, the message above them stays
	return (
		<form action={formAction} className="space-y-2">
			<input type="hidden" name="submissionId" value={submissionId} />
			<HoursField
				key={suggestedHours ?? 'none'}
				suggestedHours={suggestedHours}
				mostHours={mostHours}
				approvedHours={approvedHours}
				answer={state}
				pending={pending}
				paid={Boolean(state?.ok)}
			/>
			<FormAlerts error={state?.error} ok={state?.ok} />
		</form>
	);
}

function HoursField({
	suggestedHours,
	mostHours,
	approvedHours,
	answer,
	pending,
	paid
}: {
	suggestedHours: number | null;
	mostHours: number | null;
	approvedHours: number | null;
	answer: AdminFormState;
	pending: boolean;
	paid: boolean;
}) {
	const [hours, setHours] = useState(suggestedHours === null ? '' : String(suggestedHours));
	const [tick, setTick] = useState<{ hours: string; answer: AdminFormState } | null>(null);
	const amount = Number(hours);
	const above = approvedHours !== null && roundHours(amount) > approvedHours;
	// every answer from the server resets the form, so a tick counts for one try only
	const ticked = tick !== null && tick.hours === hours && tick.answer === answer;
	const valid = amount > 0 && (mostHours === null || amount <= mostHours);

	return (
		<div className="space-y-2">
			<div className="flex flex-wrap items-end gap-2">
				<label className="space-y-1 text-sm">
					<span className="block">Hours to pay</span>
					<Input
						name="hours"
						type="number"
						inputMode="decimal"
						min={0}
						max={mostHours ?? undefined}
						step={0.01}
						value={hours}
						onChange={(event) => {
							setHours(event.target.value);
							setTick(null);
						}}
						className="w-28"
					/>
				</label>
				<Button type="submit" disabled={pending || !valid || paid || (above && !ticked)}>
					{pending ? 'Paying…' : valid ? `Pay ${amount}h` : 'Pay'}
				</Button>
			</div>
			{valid && above && (
				<label className="flex items-start gap-2 text-sm">
					<input
						type="checkbox"
						checked={ticked}
						disabled={pending || paid}
						onChange={(event) => setTick(event.target.checked ? { hours, answer } : null)}
						className="mt-0.5 size-4 accent-govuk-black"
					/>
					<span>
						The review approved {approvedHours}h. Pay {amount}h anyway.
					</span>
				</label>
			)}
			{ticked && <input type="hidden" name="confirmAbove" value={hours} />}
		</div>
	);
}
