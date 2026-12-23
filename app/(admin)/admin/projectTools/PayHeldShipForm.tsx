'use client';

import { useActionState, useState } from 'react';
import type { AdminFormState } from '@/app/actions/admin';
import { payHeldShipAction } from '@/app/actions/heldShips';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function PayHeldShipForm({
	submissionId,
	suggestedHours,
	mostHours
}: {
	submissionId: string;
	suggestedHours: number | null;
	mostHours: number | null;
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
	pending,
	paid
}: {
	suggestedHours: number | null;
	mostHours: number | null;
	pending: boolean;
	paid: boolean;
}) {
	const [hours, setHours] = useState(suggestedHours === null ? '' : String(suggestedHours));
	const amount = Number(hours);
	const valid = amount > 0 && (mostHours === null || amount <= mostHours);

	return (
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
					onChange={(event) => setHours(event.target.value)}
					className="w-28"
				/>
			</label>
			<Button type="submit" disabled={pending || !valid || paid}>
				{pending ? 'Paying…' : valid ? `Pay ${amount}h` : 'Pay'}
			</Button>
		</div>
	);
}
