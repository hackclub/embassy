import type { Prisma } from '@/generated/prisma/client';
import { revealRecipientToken } from '@/lib/recipient-token';

export async function findEarlierPurchase(
	client: Pick<Prisma.TransactionClient, 'shopOrder' | 'passportOrder'>,
	userId: string,
	onceKey: string
): Promise<{ itemName: string; creditsSpent: number; trackToken: string | null } | null> {
	const order = await client.shopOrder.findUnique({
		where: { userId_onceKey: { userId, onceKey } },
		select: { id: true, creditsSpent: true, item: { select: { name: true } } }
	});
	if (!order) return null;
	const passport = await client.passportOrder.findFirst({
		where: { shopOrderId: order.id },
		select: { recipientToken: true }
	});
	return {
		itemName: order.item.name,
		creditsSpent: order.creditsSpent,
		trackToken: passport ? await revealRecipientToken(passport.recipientToken) : null
	};
}
