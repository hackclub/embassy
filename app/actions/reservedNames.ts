'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { AdminFormState } from '@/app/actions/admin';
import { auditLog } from '@/lib/audit';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { prisma } from '@/lib/prisma';
import { rateLimitIdentifier, RATE_LIMITS } from '@/lib/rate-limit';
import { releaseReservedName } from '@/lib/reservedNames';

const releaseSchema = z.object({
	projectId: z.string().min(1),
	name: z.string().trim().min(1).max(200)
});

export async function releaseReservedNameAction(
	_prev: AdminFormState,
	formData: FormData
): Promise<AdminFormState> {
	const actor = await getCurrentUserWithRole();
	if (!actor || !hasRole(actor.role, 'ADMIN')) {
		return { error: 'Admins and superadmins can release Hackatime names.' };
	}
	const quota = await rateLimitIdentifier(`user:${actor.id}`, RATE_LIMITS.adminWrite);
	if (!quota.allowed) return { error: 'Too many attempts. Try again later.' };

	const parsed = releaseSchema.safeParse({
		projectId: formData.get('projectId'),
		name: formData.get('name')
	});
	if (!parsed.success) return { error: 'Choose a name to release.' };
	const { projectId, name } = parsed.data;

	const released = await prisma.$transaction(async (tx) => {
		const holder = await releaseReservedName(tx, projectId, name);
		if (!holder) return false;
		await auditLog(
			{
				entityType: 'Project',
				entityId: projectId,
				action: 'HACKATIME_NAME_RELEASED',
				actor: actor.id,
				actorType: 'ADMIN',
				beforeValue: { reservedName: name, userIds: holder.userIds },
				afterValue: { reservedName: null },
				description: `Released the Hackatime name "${name}" of the deleted project "${holder.title}"`
			},
			tx
		);
		return true;
	});
	if (!released) return { error: `“${name}” isn't reserved by this project.` };

	revalidatePath('/admin/projectTools');
	return {
		ok: `Another project can link “${name}” again. Hours already paid stay counted, so it can't be shipped there yet.`
	};
}
