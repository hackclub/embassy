'use client';

import { useActionState } from 'react';
import type { AdminFormState } from '@/app/actions/admin';
import { releaseReservedNameAction } from '@/app/actions/reservedNames';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';

export function ReleaseNameForm({ projectId, names }: { projectId: string; names: string[] }) {
	const [state, formAction, pending] = useActionState<AdminFormState, FormData>(
		releaseReservedNameAction,
		undefined
	);
	return (
		<form action={formAction} className="space-y-2">
			<input type="hidden" name="projectId" value={projectId} />
			{names.length > 0 && (
				<p className="text-sm text-muted-foreground">
					Another project can link this name again. Hours already paid stay counted, so it can&apos;t
					be shipped there yet.
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				{names.map((name) => (
					<Button
						key={name}
						type="submit"
						name="name"
						value={name}
						variant="outline"
						disabled={pending}
					>
						Release “{name}”
					</Button>
				))}
			</div>
			<FormAlerts error={state?.error} ok={state?.ok} />
		</form>
	);
}
