import { cookies } from "next/headers";
import { encryptPIIFields, USER_PII_FIELDS } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";
import { resolveItemPrice } from "@/lib/shop-pricing";
import { regionForCountry, type ShopRegion } from "@/lib/shop-regions";
import { addressHeldCookie } from "@/lib/shopAddressHeld";
import { lockUserPurchases } from "./shop.service";
import { loadMakerRegion } from "./shop-pricing.service";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const addressColumns = [
	"addressLine1",
	"addressLine2",
	"addressCity",
	"addressState",
	"addressPostal",
	"addressCountry"
];

async function raisesPrice(tx: Tx, userId: string, region: ShopRegion | null): Promise<boolean> {
	const orders = await tx.shopOrder.findMany({
		where: { userId, status: "PENDING", item: { grantAmountCents: null } },
		select: {
			region: true,
			creditsSpent: true,
			quantity: true,
			item: {
				select: {
					price: true,
					regionPrices: { select: { region: true, price: true, hidden: true } }
				}
			}
		}
	});
	if (orders.length === 0) return false;
	// without a country there is no price to compare with
	if (!region) return true;
	const stored = await loadMakerRegion(tx, userId);
	return orders.some((order) => {
		// older orders have no region, so the stored address stands in for it
		if (region === (order.region ?? stored)) return false;
		const resolution = resolveItemPrice(order.item.price, order.item.regionPrices, region);
		if (resolution.status !== "priced") return true;
		return resolution.price * order.quantity > order.creditsSpent;
	});
}

async function flagHeld(): Promise<void> {
	try {
		(await cookies()).set(addressHeldCookie, "1", { maxAge: 60, path: "/", httpOnly: true });
	} catch {
		// no request to answer
	}
}

// plain values in; held means everything but the address was saved
export async function saveHcaUserData(
	userId: string,
	data: Record<string, unknown>
): Promise<{ held: boolean }> {
	const sealed = await encryptPIIFields(data, USER_PII_FIELDS);
	const country = data.addressCountry;
	const region = typeof country === "string" ? regionForCountry(country) : null;
	const hasAddress = addressColumns.some((column) => Boolean(data[column]));
	if (!hasAddress) {
		await prisma.user.update({ where: { id: userId }, data: sealed });
		return { held: false };
	}
	const held = await prisma.$transaction(async (tx) => {
		// a purchase prices from the address, so it must not run in between
		await lockUserPurchases(tx, userId);
		const blocked = await raisesPrice(tx, userId, region);
		const kept = blocked
			? Object.fromEntries(
					Object.entries(sealed).filter(([key]) => !addressColumns.includes(key))
				)
			: sealed;
		if (Object.keys(kept).length > 0) {
			await tx.user.update({ where: { id: userId }, data: kept });
		}
		return blocked;
	});
	if (held) await flagHeld();
	return { held };
}
