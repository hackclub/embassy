import { expect, mock, test } from "bun:test";
import { byId, memoryPrisma, rows, tables } from "./shopMemoryStore";

mock.module("@/lib/prisma", () => ({ prisma: memoryPrisma }));
mock.module("@/lib/audit", () => ({ auditLog: async () => undefined }));
mock.module("@/lib/encryption", () => ({
	encryptPII: async (value: string) => value,
	decryptPII: async (value: string) => value,
	decryptPIIFields: async (row: unknown) => row
}));
mock.module("@/lib/services/shop-pricing.service", () => ({ loadMakerRegion: async () => "us" }));
mock.module("@/lib/services/shop-phone.service", () => ({
	resolveShippingPhone: async () => ({ ok: true, phoneNumber: "+1 415 555 0132", changed: false }),
	saveUserPhoneNumber: async () => undefined
}));

const { buyItem, refundOrder } = await import("@/lib/services/shop.service");
const { buyGift, cancelGift, redeemGift } = await import("@/lib/services/shopGift.service");
const { adjustCredits } = await import("@/lib/services/credits.service");
const { banUser, BanError } = await import("@/lib/services/ban.service");
const { adminServiceActor } = await import("@/lib/services/serviceActor");

const startingStock = 12;
const members = ["ada", "bo", "cy", "di", "eve"];

function seeded(seed: number) {
	let state = seed;
	return (below: number) => {
		state = (state * 48271) % 2147483647;
		return state % below;
	};
}

function reset() {
	for (const table of Object.values(tables)) table.length = 0;
	for (const id of members) {
		rows("user").push({ id, email: `${id}@example.com`, role: "PARTICIPANT", bannedAt: null });
		Object.assign(byId("user", id)!, { shopTermsVersion: 1, creditsBalance: 0 });
	}
	for (const [id, price, stock] of [
		["pin", 3, startingStock],
		["kit", 11, startingStock],
		["sticker", 1, -1]
	] as const) {
		rows("shopItem").push({ id, name: id, price, stock, maxPerUser: -1, isActive: true });
		Object.assign(byId("shopItem", id)!, { category: null, grantAmountCents: null });
	}
}

const sum = (list: Record<string, unknown>[], field: string) =>
	list.reduce((total, row) => total + (row[field] as number), 0);

const movements = (where: Record<string, unknown>) =>
	rows("creditTransaction").filter((row) =>
		Object.entries(where).every(([key, value]) => row[key] === value)
	);

function assertAddsUp() {
	for (const user of rows("user")) {
		expect(user.creditsBalance).toBe(sum(movements({ userId: user.id }), "amount"));
		expect(user.creditsBalance as number).toBeGreaterThanOrEqual(0);
	}
	for (const order of rows("shopOrder")) {
		const spent = movements({ shopOrderId: order.id, type: "SPENT" });
		expect(-sum(spent, "amount")).toBe(order.creditsSpent as number);
		const returned = sum(movements({ shopOrderId: order.id, type: "REFUNDED" }), "amount");
		expect([0, order.creditsSpent]).toContain(returned);
		if (order.status === "PENDING") expect(returned).toBe(0);
		// a cancelled gift order pays its sender back, whoever cancelled it
		const gift = rows("shopGift").find((row) => row.shopOrderId === order.id);
		if (gift && order.status === "CANCELLED" && !byId("user", gift.senderId)!.bannedAt) {
			expect(returned).toBe(order.creditsSpent as number);
		}
	}
	for (const item of rows("shopItem")) {
		if ((item.stock as number) < 0) {
			expect(item.stock).toBe(-1);
			continue;
		}
		const ordered = rows("shopOrder").filter(
			(row) => row.itemId === item.id && row.status !== "CANCELLED"
		);
		const waiting = rows("shopGift").filter(
			(row) => row.itemId === item.id && !row.redeemedAt && !row.canceledAt
		);
		expect((item.stock as number) + sum(ordered, "quantity") + sum(waiting, "quantity")).toBe(
			startingStock
		);
	}
}

async function history(seed: number) {
	reset();
	const next = seeded(seed);
	const pick = <T>(list: T[]) => list[next(list.length)];
	const codes: string[] = [];
	const bans: string[] = [];
	for (let step = 0; step < 120; step++) {
		const userId = pick(members)!;
		const itemId = pick(["pin", "kit", "sticker"])!;
		const quantity = 1 + next(3);
		const actions = [
			() => adjustCredits(userId, 1 + next(30), "grant"),
			() => buyItem(userId, itemId, quantity),
			async () => {
				const onceKey = `key_${next(8)}`;
				const gift = await buyGift({ senderId: userId, itemId, quantity, region: "us", onceKey });
				codes.push(gift.code);
			},
			() => redeemGift({ receiverId: userId, code: pick(codes) ?? "" }),
			() => cancelGift({ senderId: userId, giftId: (pick(rows("shopGift"))?.id ?? "") as string }),
			() =>
				refundOrder((pick(rows("shopOrder"))?.id ?? "") as string, {
					id: "admin",
					actorType: "ADMIN"
				}),
			async () => {
				byId("shopItem", itemId)!.price = 1 + next(15);
			},
			async () => {
				if (next(6) !== 0) return;
				await banUser({ actor: adminServiceActor("admin"), targetId: userId, reason: "x" });
				bans.push(userId);
			}
		];
		// refusals are part of the history and must leave nothing behind
		await actions[next(actions.length)]!().catch((error: { code?: string }) => {
			if (!error.code && !(error instanceof BanError)) throw error;
		});
		assertAddsUp();
	}
	return { orders: rows("shopOrder").length, gifts: rows("shopGift").length, bans: bans.length };
}

test("balances, order totals and stock add up through random histories", async () => {
	const seen = { orders: 0, gifts: 0, bans: 0 };
	for (let seed = 1; seed <= 25; seed++) {
		const run = await history(seed);
		seen.orders += run.orders;
		seen.gifts += run.gifts;
		seen.bans += run.bans;
	}
	for (const count of Object.values(seen)) expect(count).toBeGreaterThan(10);
});
