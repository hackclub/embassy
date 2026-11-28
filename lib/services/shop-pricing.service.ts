import { prisma } from '@/lib/prisma';
import { decryptPIIFields } from '@/lib/encryption';
import { regionForCountry, type ShopRegion } from '@/lib/shop-regions';

type PricingClient = Pick<typeof prisma, 'user'>;

export async function loadMakerRegion(
	client: PricingClient,
	userId: string
): Promise<ShopRegion | null> {
	const row = await client.user.findUnique({
		where: { id: userId },
		select: { addressCountry: true }
	});
	if (!row?.addressCountry) return null;
	const open = await decryptPIIFields(row, ['addressCountry'] as const);
	return regionForCountry(open.addressCountry);
}
