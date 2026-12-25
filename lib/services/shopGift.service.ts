import type { Prisma } from "@/generated/prisma/client";
import { auditLog } from "@/lib/audit";
import { decryptPII, encryptPII } from "@/lib/encryption";
import { itemNeedsShipping } from "@/lib/phone-number";
import { prisma } from "@/lib/prisma";
import { resolveInternalCost } from "@/lib/shop-cost";
import {
	formatShopGiftCode,
	giftMaxMessageLength,
	giftMaxOpen,
	newShopGiftCode
} from "@/lib/shopGiftCode";
import { purchaseRefusal, resolveItemPrice } from "@/lib/shop-pricing";
import { isShopRegion, shopRegionLabels, type ShopRegion } from "@/lib/shop-regions";
import { hasAcceptedShopTerms } from "@/lib/shop-terms";
import { stripNul } from "@/lib/strip-nul";
import { spendCredits } from "./credits.service";
import {
	assertInStock,
	assertNotLocked,
	assertPriceNotRaised,
	assertWithinLimit,
	lockUserPurchases,
	reserveStock,
	ShopError
} from "./shop.service";
import { resolveShippingPhone, saveUserPhoneNumber } from "./shop-phone.service";
import { loadMakerRegion } from "./shop-pricing.service";
import { findGiftByCode, hashCode, isGiftable, openWhere } from "./shopGiftRead.service";

export {
	findOpenGift,
	getGiftOptions,
	listSentGifts,
	type GiftState,
	type SentGift
} from "./shopGiftRead.service";

type Tx = Prisma.TransactionClient;

export const unusableCodeMessage = "That code doesn't work. It may have been used or canceled.";
export const ownGiftMessage = "This is your own gift. Cancel it to get your stamps back.";
const notGiftableMessage = "That item can't be given as a gift.";
const uncancelableMessage = "That gift can't be canceled. It may have been redeemed already.";

function spendEntryId(giftId: string): string {
	return `giftSpend_${giftId}`;
}

// row locks in id order, so two gift writes can never wait on each other
async function lockUsers(tx: Tx, userIds: string[]): Promise<void> {
	for (const userId of [...new Set(userIds)].sort()) {
		await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
	}
}

async function requireMember(tx: Tx, userId: string) {
	const user = await tx.user.findUnique({
		where: { id: userId },
		select: { bannedAt: true, shopTermsVersion: true, creditsBalance: true }
	});
	if (!user || user.bannedAt) {
		throw new ShopError("banned", "Your account can't use the shop.");
	}
	return user;
}

function requireTerms(acceptedVersion: number | null): void {
	if (!hasAcceptedShopTerms(acceptedVersion)) {
		throw new ShopError("terms", "Agree to the shop terms first.");
	}
}

export async function buyGift(input: {
	senderId: string;
	itemId: string;
	quantity: number;
	region: string;
	message?: string | null;
	expectedPrice?: number;
	onceKey?: string | null;
}): Promise<{ code: string; quantity: number }> {
	const { senderId, itemId, quantity, region, onceKey } = input;
	if (!Number.isInteger(quantity) || quantity <= 0) {
		throw new ShopError("invalid_quantity", "Quantity must be a positive whole number.");
	}
	if (!isShopRegion(region)) {
		throw new ShopError("invalid_region", "Pick where your friend lives.");
	}
	const message = (stripNul(input.message) ?? "").replace(/\r\n/g, "\n").trim();
	if (message.length > giftMaxMessageLength) {
		throw new ShopError(
			"long_message",
			`Keep your message to ${giftMaxMessageLength} characters.`
		);
	}

	const code = newShopGiftCode();
	const codeEncrypted = await encryptPII(code);

	const earlier = await prisma.$transaction(async (tx) => {
		await lockUserPurchases(tx, senderId);
		await lockUsers(tx, [senderId]);
		if (onceKey) {
			const sent = await tx.shopGift.findUnique({
				where: { senderId_onceKey: { senderId, onceKey } },
				select: { codeEncrypted: true, quantity: true }
			});
			if (sent) return sent;
		}
		const sender = await requireMember(tx, senderId);
		requireTerms(sender.shopTermsVersion);

		const item = await tx.shopItem.findUnique({
			where: { id: itemId },
			include: { regionPrices: true }
		});
		if (!item || !isGiftable(item)) throw new ShopError("not_giftable", notGiftableMessage);
		await assertNotLocked(tx, item.id);

		const resolution = resolveItemPrice(item.price, item.regionPrices, region);
		if (resolution.status !== "priced") {
			throw new ShopError(
				purchaseRefusal(resolution)?.code ?? "unavailable",
				`That item isn't available in ${shopRegionLabels[region]}.`
			);
		}
		assertPriceNotRaised(item.name, resolution.price, input.expectedPrice);
		assertInStock(item, quantity);
		if (item.maxPerUser >= 0 && quantity > item.maxPerUser) {
			throw new ShopError(
				"limit_reached",
				`One person can only have ${item.maxPerUser} × "${item.name}".`
			);
		}

		const openCount = await tx.shopGift.count({ where: { senderId, ...openWhere } });
		if (openCount >= giftMaxOpen) {
			throw new ShopError(
				"too_many_gifts",
				`You already have ${giftMaxOpen} gifts waiting. Cancel one or wait for a friend to redeem it.`
			);
		}

		const total = resolution.price * quantity;
		if (sender.creditsBalance < total) {
			const shortfall = total - sender.creditsBalance;
			throw new ShopError(
				"insufficient_credits",
				`You need ${shortfall} more stamp${shortfall === 1 ? "" : "s"} for this gift.`
			);
		}

		const gift = await tx.shopGift.create({
			data: {
				senderId,
				itemId: item.id,
				quantity,
				region,
				creditsSpent: total,
				unitCostCents: resolveInternalCost(item, item.regionPrices, region),
				message: message || null,
				codeHash: hashCode(code),
				codeEncrypted,
				onceKey: onceKey ?? null
			},
			select: { id: true }
		});
		if (total > 0) {
			await spendCredits(
				{
					userId: senderId,
					amount: total,
					entryId: spendEntryId(gift.id),
					description: `Gift: ${quantity} × ${item.name}`,
					actor: { id: senderId, actorType: "RECIPIENT" },
					itemId: item.id,
					itemName: item.name,
					quantity
				},
				tx
			);
		}
		await reserveStock(tx, item, quantity);
		await auditLog(
			{
				entityType: "ShopGift",
				entityId: gift.id,
				action: "GIFT_CREATED",
				actor: senderId,
				actorType: "RECIPIENT",
				afterValue: { itemId: item.id, quantity, region, creditsSpent: total },
				description: `Bought a gift of ${quantity} × ${item.name}`
			},
			tx
		);
		return null;
	});

	if (earlier) {
		const sentCode = await decryptPII(earlier.codeEncrypted);
		return { code: formatShopGiftCode(sentCode), quantity: earlier.quantity };
	}
	return { code: formatShopGiftCode(code), quantity };
}

function wrongRegionMessage(region: string): string {
	const label = shopRegionLabels[region as ShopRegion] ?? region;
	return `This gift is for someone who lives in: ${label}. It can't be redeemed from your region.`;
}

export async function redeemGift(input: {
	receiverId: string;
	code: string;
	phoneNumber?: string | null;
	note?: string | null;
	visitorId?: string | null;
}): Promise<{ itemName: string; orderId: string }> {
	const { receiverId } = input;
	const gift = await findGiftByCode(input.code);
	if (!gift) throw new ShopError("unusable_code", unusableCodeMessage);
	if (gift.senderId === receiverId) throw new ShopError("own_gift", ownGiftMessage);

	const { item, quantity } = gift;
	const phone = itemNeedsShipping(item)
		? await resolveShippingPhone(receiverId, input.phoneNumber)
		: null;
	const note = (stripNul(input.note) ?? "").trim().slice(0, 500);
	const summary = `Redeemed a gift of ${quantity} × ${item.name}`;

	const orderId = await prisma.$transaction(async (tx) => {
		await lockUserPurchases(tx, receiverId);
		await lockUsers(tx, [receiverId, gift.senderId]);
		const receiver = await requireMember(tx, receiverId);
		requireTerms(receiver.shopTermsVersion);
		const sender = await tx.user.findUnique({
			where: { id: gift.senderId },
			select: { bannedAt: true }
		});
		if (!sender || sender.bannedAt) {
			throw new ShopError("unusable_code", unusableCodeMessage);
		}

		const region = await loadMakerRegion(tx, receiverId);
		if (!region) {
			const refusal = purchaseRefusal({ status: "noRegion" });
			throw new ShopError(
				"no_region",
				refusal?.message ?? "Add your address before redeeming."
			);
		}
		if (region !== gift.region) {
			throw new ShopError("wrong_region", wrongRegionMessage(gift.region));
		}
		if (phone && !phone.ok) throw new ShopError("phone", phone.error);
		await assertWithinLimit(tx, receiverId, item, quantity);

		const claimed = await tx.shopGift.updateMany({
			where: { id: gift.id, ...openWhere },
			data: { redeemedAt: new Date(), recipientId: receiverId }
		});
		if (claimed.count !== 1) throw new ShopError("unusable_code", unusableCodeMessage);

		if (phone?.ok && phone.changed) {
			await saveUserPhoneNumber(tx, receiverId, phone.phoneNumber);
		}
		const order = await tx.shopOrder.create({
			data: {
				userId: receiverId,
				itemId: item.id,
				quantity,
				creditsSpent: gift.creditsSpent,
				status: "PENDING",
				note: note ? `${summary}. Note: ${note}` : summary,
				visitorId: input.visitorId ?? null,
				region: gift.region,
				unitCostCents: gift.unitCostCents
			},
			select: { id: true }
		});
		await tx.shopGift.update({ where: { id: gift.id }, data: { shopOrderId: order.id } });
		// budget totals expect every shop spend to point at its order
		await tx.creditTransaction.updateMany({
			where: { id: spendEntryId(gift.id) },
			data: { shopOrderId: order.id }
		});
		await auditLog(
			{
				entityType: "ShopGift",
				entityId: gift.id,
				action: "GIFT_REDEEMED",
				actor: receiverId,
				actorType: "RECIPIENT",
				afterValue: { shopOrderId: order.id, itemId: item.id, quantity },
				description: summary
			},
			tx
		);
		return order.id;
	});

	return { itemName: item.name, orderId };
}

export async function cancelGift(input: { senderId: string; giftId: string }): Promise<void> {
	const { senderId, giftId } = input;
	await prisma.$transaction(async (tx) => {
		await lockUsers(tx, [senderId]);
		await requireMember(tx, senderId);

		const claimed = await tx.shopGift.updateMany({
			where: { id: giftId, senderId, ...openWhere },
			data: { canceledAt: new Date() }
		});
		if (claimed.count !== 1) throw new ShopError("not_cancelable", uncancelableMessage);

		const gift = await tx.shopGift.findUniqueOrThrow({
			where: { id: giftId },
			select: {
				quantity: true,
				creditsSpent: true,
				item: { select: { id: true, name: true, stock: true } }
			}
		});
		if (gift.creditsSpent > 0) {
			await tx.creditTransaction.create({
				data: {
					userId: senderId,
					amount: gift.creditsSpent,
					type: "REFUNDED",
					description: `Refund for canceled gift: ${gift.item.name}`
				}
			});
			await tx.user.update({
				where: { id: senderId },
				data: { creditsBalance: { increment: gift.creditsSpent } }
			});
		}
		if (gift.item.stock !== null && gift.item.stock >= 0) {
			await tx.shopItem.updateMany({
				where: { id: gift.item.id, stock: { gte: 0 } },
				data: { stock: { increment: gift.quantity } }
			});
		}
		await auditLog(
			{
				entityType: "ShopGift",
				entityId: giftId,
				action: "GIFT_CANCELED",
				actor: senderId,
				actorType: "RECIPIENT",
				afterValue: { creditsRefunded: gift.creditsSpent, quantity: gift.quantity },
				description: `Canceled a gift of ${gift.quantity} × ${gift.item.name}`
			},
			tx
		);
	});
}
