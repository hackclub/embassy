"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createLogger } from "@/lib/logger";
import { readOnceKey } from "@/lib/onceKey";
import { getCurrentUserWithRole } from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { ShopError } from "@/lib/services/shop.service";
import { buyGift, cancelGift, redeemGift } from "@/lib/services/shopGift.service";
import { readExpectedPrice } from "@/lib/shop-pricing";
import { formText } from "@/lib/strip-nul";
import { normalizeVisitorId, visitCookie } from "@/lib/visits";

export type BuyGiftState = { error?: string; gift?: { code: string; quantity: number } };
export type RedeemGiftState = {
	error?: string;
	redeemed?: { itemName: string; orderId: string };
};
export type CancelGiftState = { error?: string; canceled?: boolean };

const signInPath = "/api/auth/signin?callbackUrl=/me/gift";
const tooManyMessage = "Too many attempts. Try again later.";
const giftLogger = createLogger({ component: "shop-gift" });

function failureMessage(error: unknown): string {
	if (error instanceof ShopError) return error.message;
	const code = (error as { code?: string } | null)?.code;
	if (code === "INSUFFICIENT_CREDITS") return "You don't have enough stamps for this.";
	// only the name and code: a database error message can quote its arguments
	giftLogger.error(
		{ name: error instanceof Error ? error.name : typeof error, code },
		"shop_gift_action_failed"
	);
	return "Something went wrong. Try again.";
}

function refreshGiftPages(): void {
	revalidatePath("/me/shop");
	revalidatePath("/me/gift");
}

export async function buyGiftAction(
	_prev: BuyGiftState,
	formData: FormData
): Promise<BuyGiftState> {
	const user = await getCurrentUserWithRole();
	if (!user) redirect(signInPath);

	const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.shopBuy);
	if (!quota.allowed) return { error: tooManyMessage };

	const itemId = formText(formData.get("itemId"));
	if (!itemId) return { error: "Missing item." };
	const quantity = formText(formData.get("quantity")) ?? "";
	if (!/^\d{1,6}$/.test(quantity)) return { error: "Pick how many to give." };

	try {
		const gift = await buyGift({
			senderId: user.id,
			itemId,
			quantity: Number(quantity),
			region: formText(formData.get("region")) ?? "",
			message: formText(formData.get("message")),
			expectedPrice: readExpectedPrice(formData),
			onceKey: readOnceKey(formData.get("onceKey"))
		});
		refreshGiftPages();
		return { gift };
	} catch (error) {
		// reloads the price the form shows
		if (error instanceof ShopError && error.code === "price_changed") refreshGiftPages();
		return { error: failureMessage(error) };
	}
}

export async function redeemGiftAction(
	_prev: RedeemGiftState,
	formData: FormData
): Promise<RedeemGiftState> {
	const user = await getCurrentUserWithRole();
	if (!user) redirect(signInPath);

	const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.giftRedeem);
	if (!quota.allowed) return { error: tooManyMessage };

	try {
		const redeemed = await redeemGift({
			receiverId: user.id,
			code: formText(formData.get("code")) ?? "",
			phoneNumber: formText(formData.get("phoneNumber")),
			note: formText(formData.get("note")),
			visitorId: normalizeVisitorId((await cookies()).get(visitCookie)?.value)
		});
		refreshGiftPages();
		return { redeemed };
	} catch (error) {
		return { error: failureMessage(error) };
	}
}

export async function cancelGiftAction(
	_prev: CancelGiftState,
	formData: FormData
): Promise<CancelGiftState> {
	const user = await getCurrentUserWithRole();
	if (!user) redirect(signInPath);

	const giftId = formText(formData.get("giftId"));
	if (!giftId) return { error: "Missing gift." };

	try {
		await cancelGift({ senderId: user.id, giftId });
		refreshGiftPages();
		return { canceled: true };
	} catch (error) {
		return { error: failureMessage(error) };
	}
}
