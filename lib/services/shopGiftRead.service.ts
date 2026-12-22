import { createHash } from "crypto";
import { decryptPII } from "@/lib/encryption";
import logger from "@/lib/logger";
import { itemNeedsShipping } from "@/lib/phone-number";
import { prisma } from "@/lib/prisma";
import { formatShopGiftCode, normalizeShopGiftCode } from "@/lib/shopGiftCode";
import { resolveItemPrice } from "@/lib/shop-pricing";
import { shopRegions } from "@/lib/shop-regions";

export type GiftState = "waiting" | "redeemed" | "canceled";

export type SentGift = {
	id: string;
	itemId: string;
	itemName: string;
	imageUrl: string | null;
	quantity: number;
	region: string;
	message: string | null;
	createdAt: Date;
	state: GiftState;
	code: string | null;
};

export const openWhere = { redeemedAt: null, canceledAt: null };

export function hashCode(code: string): string {
	return createHash("sha256").update(code).digest("hex");
}

export function isGiftable(item: { isActive: boolean; category: string | null }): boolean {
	return item.isActive && item.category !== "passport";
}

export async function getGiftOptions(
	itemId: string
): Promise<{ region: string; price: number | null }[] | null> {
	const item = await prisma.shopItem.findUnique({
		where: { id: itemId },
		select: {
			price: true,
			isActive: true,
			category: true,
			regionPrices: { select: { region: true, price: true, hidden: true } }
		}
	});
	if (!item || !isGiftable(item)) return null;
	return shopRegions.map((region) => {
		const resolution = resolveItemPrice(item.price, item.regionPrices, region);
		return { region, price: resolution.status === "priced" ? resolution.price : null };
	});
}

export async function findGiftByCode(code: string) {
	const normalized = normalizeShopGiftCode(code);
	if (!normalized) return null;
	const gift = await prisma.shopGift.findUnique({
		where: { codeHash: hashCode(normalized) },
		select: {
			id: true,
			senderId: true,
			itemId: true,
			quantity: true,
			region: true,
			creditsSpent: true,
			unitCostCents: true,
			message: true,
			redeemedAt: true,
			canceledAt: true,
			sender: { select: { bannedAt: true } },
			item: {
				select: {
					id: true,
					name: true,
					imageUrl: true,
					category: true,
					grantAmountCents: true,
					maxPerUser: true
				}
			}
		}
	});
	if (!gift || gift.redeemedAt || gift.canceledAt || gift.sender.bannedAt) return null;
	return gift;
}

export async function findOpenGift(code: string) {
	const gift = await findGiftByCode(code);
	if (!gift) return null;
	return {
		itemId: gift.itemId,
		itemName: gift.item.name,
		imageUrl: gift.item.imageUrl,
		quantity: gift.quantity,
		region: gift.region,
		needsShipping: itemNeedsShipping(gift.item),
		message: gift.message,
		senderId: gift.senderId
	};
}

async function revealCode(stored: string): Promise<string | null> {
	try {
		return formatShopGiftCode(await decryptPII(stored)) || null;
	} catch (error) {
		logger.error(
			{ err: error instanceof Error ? error.message : String(error) },
			"shop_gift_code_decrypt_failed"
		);
		return null;
	}
}

export async function listSentGifts(senderId: string): Promise<SentGift[]> {
	const gifts = await prisma.shopGift.findMany({
		where: { senderId },
		orderBy: { createdAt: "desc" },
		select: {
			id: true,
			itemId: true,
			quantity: true,
			region: true,
			message: true,
			createdAt: true,
			redeemedAt: true,
			canceledAt: true,
			codeEncrypted: true,
			item: { select: { name: true, imageUrl: true } }
		}
	});
	return Promise.all(
		gifts.map(async (gift): Promise<SentGift> => {
			const state: GiftState = gift.redeemedAt
				? "redeemed"
				: gift.canceledAt
					? "canceled"
					: "waiting";
			return {
				id: gift.id,
				itemId: gift.itemId,
				itemName: gift.item.name,
				imageUrl: gift.item.imageUrl,
				quantity: gift.quantity,
				region: gift.region,
				message: gift.message,
				createdAt: gift.createdAt,
				state,
				code: state === "waiting" ? await revealCode(gift.codeEncrypted) : null
			};
		})
	);
}
