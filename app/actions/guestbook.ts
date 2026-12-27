'use server';

import { revalidatePath } from 'next/cache';
import { getActiveUser } from '@/lib/active-user';
import { auditLog } from '@/lib/audit';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { prisma } from '@/lib/prisma';
import { guestbookOn } from '@/lib/profile/guestbook';
import { checkPlacement, type GuestbookPlacement } from '@/lib/profile/guestbookArt';
import { findVisibleMaker } from '@/lib/profile/publicProfile';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';

export type GuestbookState = { error?: string };

const signInAgain = 'You need to sign in again.';
const slowDown = 'Slow down. Try again in a few minutes.';
const gone = 'This page is not there any more.';

async function allowed(userId: string): Promise<boolean> {
	return (await rateLimitIdentifier(`user:${userId}`, RATE_LIMITS.guestbook)).allowed;
}

export async function leaveStickerAction(
	username: string,
	input: GuestbookPlacement
): Promise<GuestbookState> {
	const user = await getActiveUser();
	if (!user) return { error: signInAgain };
	if (!(await allowed(user.id))) return { error: slowDown };
	const placement = checkPlacement(input);
	if (!placement) return { error: 'That sticker does not fit there.' };
	const maker = await findVisibleMaker(String(username));
	if (!maker || maker.isPrivate) return { error: gone };
	if (maker.userId === user.id) return { error: 'That is your own page.' };
	if (!(await guestbookOn(maker.userId))) return { error: 'This guestbook is closed.' };

	const pair = { profileUserId: maker.userId, visitorId: user.id };
	const move = () =>
		prisma.guestbookSticker.updateMany({ where: { ...pair, removedAt: null }, data: placement });
	if ((await move()).count === 0) {
		const added = await prisma.guestbookSticker.createMany({
			data: [{ ...pair, ...placement }],
			skipDuplicates: true
		});
		// either a second click got there first, or the sticker was taken off for good
		if (added.count === 0 && (await move()).count === 0) {
			return { error: 'You can’t leave a sticker here.' };
		}
	}
	revalidatePath(`/u/${maker.username}`);
	return {};
}

export async function takeStickerBackAction(username: string): Promise<GuestbookState> {
	const user = await getActiveUser();
	if (!user) return { error: signInAgain };
	if (!(await allowed(user.id))) return { error: slowDown };
	const maker = await findVisibleMaker(String(username));
	if (!maker) return { error: gone };
	await prisma.guestbookSticker.deleteMany({
		where: { profileUserId: maker.userId, visitorId: user.id, removedAt: null }
	});
	revalidatePath(`/u/${maker.username}`);
	return {};
}

export async function removeStickerAction(stickerId: string): Promise<GuestbookState> {
	const user = await getActiveUser();
	if (!user) return { error: signInAgain };
	if (!(await allowed(user.id))) return { error: slowDown };
	const sticker = await prisma.guestbookSticker.findUnique({
		where: { id: String(stickerId) },
		select: { id: true, profileUserId: true }
	});
	const isOwner = sticker?.profileUserId === user.id;
	const actor = isOwner ? null : await getCurrentUserWithRole();
	if (!isOwner && !(actor && hasRole(actor.role, 'ADMIN'))) {
		return { error: 'You can’t remove that.' };
	}
	if (!sticker) return {};
	const removed = await prisma.guestbookSticker.updateMany({
		where: { id: sticker.id, removedAt: null },
		data: { removedAt: new Date(), removedById: user.id }
	});
	if (!isOwner && removed.count > 0) {
		await auditLog({
			entityType: 'GuestbookSticker',
			entityId: sticker.id,
			action: 'GUESTBOOK_STICKER_REMOVED',
			actor: user.id,
			actorType: 'ADMIN',
			description: 'Removed a sticker from a guestbook'
		});
	}
	revalidatePath('/u/[username]', 'page');
	return {};
}

export async function setGuestbookEnabledAction(formData: FormData): Promise<void> {
	const user = await getActiveUser();
	if (!user) return;
	const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileSwitch);
	if (!quota.allowed) return;
	await prisma.makerProfile.updateMany({
		where: { userId: user.id },
		data: { guestbookEnabled: formData.get('guestbookEnabled') === 'true' }
	});
	revalidatePath('/me/settings');
	revalidatePath('/u/[username]', 'page');
}
