'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { rateLimitIdentifier, RATE_LIMITS } from '@/lib/rate-limit';
import { payHeldShip } from '@/lib/services/heldShip.service';
import type { AdminFormState } from './admin';

function isNumber(text: string): boolean {
	return /^\d+(\.\d+)?$/.test(text);
}

export async function payHeldShipAction(
	_prev: AdminFormState,
	formData: FormData
): Promise<AdminFormState> {
	const actor = await getCurrentUserWithRole();
	if (!actor) redirect('/api/auth/signin?callbackUrl=/admin/projectTools');
	if (!hasRole(actor.role, 'ADMIN')) {
		return { error: 'Admins and superadmins can pay a held ship.' };
	}
	const quota = await rateLimitIdentifier(`user:${actor.id}`, RATE_LIMITS.adminWrite);
	if (!quota.allowed) return { error: 'Too many changes at once. Try again soon.' };

	const submissionId = String(formData.get('submissionId') ?? '').trim();
	const hours = String(formData.get('hours') ?? '').trim();
	if (!submissionId) return { error: 'Invalid submission.' };
	if (!isNumber(hours)) return { error: 'Hours must be a number.' };
	const confirmAbove = String(formData.get('confirmAbove') ?? '').trim();

	const result = await payHeldShip({
		actorId: actor.id,
		actorIsSuperadmin: hasRole(actor.role, 'SUPERADMIN'),
		submissionId,
		hours: Number(hours),
		confirmAbove: isNumber(confirmAbove) ? Number(confirmAbove) : undefined
	});
	for (const path of [
		'/admin/projectTools',
		'/admin/journals',
		'/admin/projects',
		'/me/projects'
	]) {
		revalidatePath(path);
	}
	return result.ok ? { ok: result.message } : { error: result.error };
}
