'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUserWithRole } from '@/lib/org';
import { prisma } from '@/lib/prisma';

export async function dismissOnboardingAction(): Promise<void> {
	const user = await getCurrentUserWithRole();
	if (!user) return;

	// updateMany so a second click keeps the first dismissal time
	await prisma.user.updateMany({
		where: { id: user.id, onboardingDismissedAt: null },
		data: { onboardingDismissedAt: new Date() }
	});
	revalidatePath('/me');
}
