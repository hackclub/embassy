import { beforeEach, describe, expect, it, mock } from "bun:test";

type Row = Record<string, unknown>;

const tables = {
	user: [] as Row[],
	shopItem: [] as Row[],
	shopGift: [] as Row[],
	shopOrder: [] as Row[],
	creditTransaction: [] as Row[],
	audit: [] as Row[]
};
type TableName = keyof typeof tables;

let nextId = 0;
let openLocks = 0;
const regions = new Map<string, string>();

function matches(row: Row, where: Row): boolean {
	return Object.entries(where).every(([key, wanted]) => {
		if (wanted && typeof wanted === "object") {
			const rule = wanted as { gte?: number; not?: unknown };
			if (rule.gte !== undefined) return (row[key] as number) >= rule.gte;
			if ("not" in rule) return row[key] !== rule.not;
		}
		return row[key] === wanted;
	});
}

function apply(row: Row, data: Row): void {
	for (const [key, value] of Object.entries(data)) {
		const step = value as { increment?: number; decrement?: number } | null;
		if (step?.increment !== undefined) row[key] = (row[key] as number) + step.increment;
		else if (step?.decrement !== undefined) row[key] = (row[key] as number) - step.decrement;
		else row[key] = value;
	}
}

const byId = (name: TableName, id: unknown) => tables[name].find((row) => row.id === id);

function withRelations(name: TableName, row: Row): Row {
	if (name === "shopGift") {
		return { ...row, item: byId("shopItem", row.itemId), sender: byId("user", row.senderId) };
	}
	if (name === "shopOrder") return { ...row, item: byId("shopItem", row.itemId) };
	return { ...row };
}

function model(name: TableName) {
	// a compound unique key arrives as one nested object
	const flat = ({ senderId_onceKey: pair, ...rest }: Row): Row => ({ ...rest, ...(pair as Row) });
	const find = (where: Row) => tables[name].find((row) => matches(row, flat(where)));
	const read = async ({ where }: { where: Row }) => {
		const row = find(where);
		return row ? withRelations(name, row) : null;
	};
	return {
		findUnique: read,
		findUniqueOrThrow: async (args: { where: Row }) => {
			const row = await read(args);
			if (!row) throw new Error("missing");
			return row;
		},
		findMany: async ({ where }: { where: Row }) =>
			tables[name].filter((row) => matches(row, where)).map((row) => withRelations(name, row)),
		count: async ({ where }: { where: Row }) =>
			tables[name].filter((row) => matches(row, where)).length,
		aggregate: async ({ where }: { where: Row }) => ({
			_sum: {
				quantity: tables[name]
					.filter((row) => matches(row, where))
					.reduce((sum, row) => sum + (row.quantity as number), 0)
			}
		}),
		create: async ({ data }: { data: Row }) => {
			const defaults =
				name === "shopGift"
					? { redeemedAt: null, canceledAt: null, shopOrderId: null, createdAt: new Date() }
					: {};
			const row = { ...defaults, ...data, id: data.id ?? `${name}${++nextId}` };
			tables[name].push(row);
			return { ...row };
		},
		update: async ({ where, data }: { where: Row; data: Row }) => {
			const row = find(where);
			if (!row) throw new Error("missing");
			apply(row, data);
			return { ...row };
		},
		updateMany: async ({ where, data }: { where: Row; data: Row }) => {
			const rows = tables[name].filter((row) => matches(row, where));
			for (const row of rows) apply(row, data);
			return { count: rows.length };
		}
	};
}

const client = {
	$executeRaw: async () => 0,
	communityGoal: { count: async () => openLocks },
	$queryRaw: async () => [],
	user: model("user"),
	shopItem: model("shopItem"),
	shopGift: model("shopGift"),
	shopOrder: model("shopOrder"),
	passportOrder: { updateMany: async () => ({ count: 0 }) },
	creditTransaction: model("creditTransaction"),
	project: { updateMany: async () => ({ count: 0 }) },
	mcpToken: { updateMany: async () => ({ count: 0 }) },
	mcpOAuthRefreshToken: { updateMany: async () => ({ count: 0 }) },
	session: { deleteMany: async () => ({ count: 0 }) },
	submission: { findMany: async () => [] }
};

// one transaction at a time stands in for the row locks, and a throw rolls back
let queue: Promise<unknown> = Promise.resolve();
const db = {
	...client,
	$transaction: (run: (tx: typeof client) => Promise<unknown>) => {
		const next = queue.then(async () => {
			const snapshot = structuredClone(tables);
			try {
				return await run(client);
			} catch (error) {
				for (const name of Object.keys(tables) as TableName[]) {
					tables[name].splice(0, Infinity, ...snapshot[name]);
				}
				throw error;
			}
		});
		queue = next.catch(() => undefined);
		return next;
	}
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/audit", () => ({
	auditLog: async (entry: Row) => {
		tables.audit.push(entry);
	}
}));
mock.module("@/lib/encryption", () => ({
	encryptPII: async (value: string) => `sealed:${[...value].reverse().join("")}`,
	decryptPII: async (value: string) => [...value.slice("sealed:".length)].reverse().join(""),
	decryptPIIFields: async (row: Row) => row
}));
mock.module("./shop-pricing.service", () => ({
	loadMakerRegion: async (_client: unknown, userId: string) => regions.get(userId) ?? null
}));
let storedPhone: string | null = "+1 415 555 0132";
mock.module("./shop-phone.service", () => ({
	resolveShippingPhone: async (_userId: string, submitted?: string | null) =>
		submitted || storedPhone
			? { ok: true, phoneNumber: submitted || storedPhone, changed: false }
			: { ok: false, error: "Add a phone number so the courier can reach you." },
	saveUserPhoneNumber: async () => undefined
}));

mock.module("@/lib/exploreCache", () => ({ expireExplore: () => undefined }));

const gifts = await import("./shopGift.service");
const { banUser, unbanUser } = await import("./ban.service");
const { adminServiceActor } = await import("./serviceActor");
const { refundOrder } = await import("./shop.service");

const user = (id: string) => byId("user", id) as Row;
const item = () => byId("shopItem", "sticker") as Row;
const balance = (id: string) => user(id).creditsBalance as number;

const purchase = {
	senderId: "sender",
	itemId: "sticker",
	quantity: 2,
	region: "in",
	message: "happy shipping"
};

const buy = async (change: Partial<typeof purchase> = {}) =>
	(await gifts.buyGift({ ...purchase, ...change })).code;

const redeem = (code: string, receiverId = "friend") =>
	gifts.redeemGift({ receiverId, code });

const giftId = () => tables.shopGift[0]?.id as string;
const cancel = (senderId = "sender") => gifts.cancelGift({ senderId, giftId: giftId() });
const state = () => JSON.stringify({ ...tables, audit: [] });

beforeEach(() => {
	for (const rows of Object.values(tables)) rows.length = 0;
	storedPhone = "+1 415 555 0132";
	regions.clear();
	regions.set("sender", "us");
	regions.set("friend", "in");
	regions.set("other", "in");
	for (const id of ["sender", "friend", "other"]) {
		tables.user.push({ id, bannedAt: null, shopTermsVersion: 1, creditsBalance: 100 });
	}
	tables.shopItem.push({
		id: "sticker",
		name: "Stickers",
		imageUrl: null,
		category: "swag",
		grantAmountCents: null,
		isActive: true,
		price: 30,
		costCents: 500,
		stock: 5,
		maxPerUser: -1,
		regionPrices: [
			{ region: "in", price: 20, hidden: false, costCents: 300 },
			{ region: "gb", price: null, hidden: true }
		]
	});
});

describe("buyGift", () => {
	it("returns the first gift when the same purchase is sent again", async () => {
		const onceKey = "0f8b7d0e-3c1a-4a52-9c0d-2a4f1c9b7e11";
		const first = await gifts.buyGift({ ...purchase, onceKey });
		item().isActive = false;
		expect(await gifts.buyGift({ ...purchase, onceKey })).toEqual(first);
		expect(tables.shopGift).toHaveLength(1);
		expect(balance("sender")).toBe(60);
		expect(item().stock).toBe(3);
	});

	it("charges the friend's region price, not the sender's, and takes stock once", async () => {
		await buy();
		expect(balance("sender")).toBe(60);
		expect(item().stock).toBe(3);
		expect(tables.shopGift[0]).toMatchObject({
			creditsSpent: 40,
			region: "in",
			unitCostCents: 300
		});
		expect(tables.creditTransaction).toMatchObject([{ userId: "sender", amount: -40 }]);
		expect(tables.shopOrder).toHaveLength(0);
	});

	it("changes nothing when the sender has too few stamps", async () => {
		user("sender").creditsBalance = 39;
		const before = state();
		await expect(buy()).rejects.toThrow("You need 1 more stamp");
		expect(state()).toBe(before);
	});

	it("refuses a region where the item is hidden", async () => {
		await expect(buy({ region: "gb" })).rejects.toThrow("isn't available");
		expect(balance("sender")).toBe(100);
	});

	it("refuses an item that a goal has locked", async () => {
		openLocks = 1;
		await expect(buy()).rejects.toThrow("locked until we reach the community goal");
		openLocks = 0;
		expect(balance("sender")).toBe(100);
	});

	it("refuses passports and inactive items", async () => {
		for (const change of [{ category: "passport" }, { isActive: false }]) {
			Object.assign(item(), { category: "swag", isActive: true }, change);
			await expect(buy()).rejects.toThrow("can't be given as a gift");
			expect(await gifts.getGiftOptions("sticker")).toBeNull();
		}
		expect(balance("sender")).toBe(100);
	});

	it("limits quantity to stock and the per person maximum", async () => {
		await expect(buy({ quantity: 6 })).rejects.toThrow("left in stock");
		item().maxPerUser = 1;
		await expect(buy()).rejects.toThrow("One person can only have 1");
	});

	it("needs accepted terms and an unbanned sender", async () => {
		user("sender").shopTermsVersion = null;
		await expect(buy()).rejects.toThrow("shop terms");
		Object.assign(user("sender"), { shopTermsVersion: 1, bannedAt: new Date() });
		await expect(buy()).rejects.toThrow("can't use the shop");
		expect(balance("sender")).toBe(100);
	});

	it("allows at most 10 open gifts", async () => {
		item().stock = null;
		user("sender").creditsBalance = 1000;
		for (let count = 0; count < 10; count++) await buy({ quantity: 1 });
		await expect(buy({ quantity: 1 })).rejects.toThrow("10 gifts waiting");
		expect(balance("sender")).toBe(800);
	});

	it("rejects a message over 140 characters", async () => {
		await expect(buy({ message: "a".repeat(141) })).rejects.toThrow("140");
	});
});

describe("redeemGift", () => {
	it("gives the receiver the order without a second spend or stock change", async () => {
		const code = await buy();
		const result = await redeem(code.toLowerCase());
		expect(result.itemName).toBe("Stickers");
		expect(tables.shopOrder).toMatchObject([
			{
				userId: "friend",
				quantity: 2,
				creditsSpent: 40,
				region: "in",
				unitCostCents: 300,
				status: "PENDING"
			}
		]);
		expect(tables.shopGift[0]).toMatchObject({
			recipientId: "friend",
			shopOrderId: result.orderId
		});
		expect(tables.creditTransaction).toHaveLength(1);
		expect(tables.creditTransaction[0]?.shopOrderId).toBe(result.orderId);
		expect(item().stock).toBe(3);
		expect(balance("friend")).toBe(100);
	});

	it("still works after the item's price changes or it goes inactive", async () => {
		const code = await buy();
		Object.assign(item(), { price: 999, isActive: false });
		await redeem(code);
		expect(tables.shopOrder[0]?.creditsSpent).toBe(40);
	});

	it("redeems only once, even for two people at the same moment", async () => {
		const code = await buy();
		const results = await Promise.allSettled([redeem(code), redeem(code, "other")]);
		expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
		await expect(redeem(code)).rejects.toThrow(gifts.unusableCodeMessage);
		expect(tables.shopOrder).toHaveLength(1);
	});

	it("changes nothing for a receiver in another region and names the right one", async () => {
		const code = await buy();
		regions.set("friend", "ca");
		const before = state();
		await expect(redeem(code)).rejects.toThrow("lives in: India");
		expect(state()).toBe(before);
	});

	it("refuses the sender's own gift", async () => {
		const code = await buy();
		await expect(redeem(code, "sender")).rejects.toThrow(gifts.ownGiftMessage);
		expect(tables.shopOrder).toHaveLength(0);
	});

	it("gives a banned sender's code the same answer as a bad one", async () => {
		const code = await buy();
		user("sender").bannedAt = new Date();
		await expect(redeem(code)).rejects.toThrow(gifts.unusableCodeMessage);
		await expect(redeem("ZZZZ-ZZZZ-ZZZZ")).rejects.toThrow(gifts.unusableCodeMessage);
		expect(await gifts.findOpenGift(code)).toBeNull();
	});

	it("refuses a banned receiver, or one without terms or a phone", async () => {
		const code = await buy();
		const before = () => expect(tables.shopOrder).toHaveLength(0);
		user("friend").bannedAt = new Date();
		await expect(redeem(code)).rejects.toThrow("can't use the shop");
		Object.assign(user("friend"), { bannedAt: null, shopTermsVersion: null });
		await expect(redeem(code)).rejects.toThrow("shop terms");
		user("friend").shopTermsVersion = 1;
		storedPhone = null;
		await expect(redeem(code)).rejects.toThrow("phone number");
		before();
		expect(tables.shopGift[0]?.redeemedAt).toBeNull();
	});

	it("counts the receiver's orders against the per person maximum", async () => {
		const code = await buy();
		item().maxPerUser = 2;
		tables.shopOrder.push({
			id: "earlier",
			userId: "friend",
			itemId: "sticker",
			quantity: 1,
			status: "FULFILLED"
		});
		await expect(redeem(code)).rejects.toThrow("only buy 1 more");
		expect(tables.shopGift[0]?.redeemedAt).toBeNull();
	});
});

describe("cancelGift", () => {
	it("returns stamps and stock exactly once", async () => {
		const code = await buy();
		await cancel();
		await expect(cancel()).rejects.toThrow("can't be canceled");
		await expect(redeem(code)).rejects.toThrow(gifts.unusableCodeMessage);
		expect(balance("sender")).toBe(100);
		expect(item().stock).toBe(5);
		expect(tables.creditTransaction.map((row) => [row.type ?? "SPENT", row.amount])).toEqual([
			["SPENT", -40],
			["REFUNDED", 40]
		]);
	});

	it("refuses someone else's gift and a redeemed one", async () => {
		const code = await buy();
		await expect(cancel("other")).rejects.toThrow("can't be canceled");
		await redeem(code);
		await expect(cancel()).rejects.toThrow("can't be canceled");
		expect(balance("sender")).toBe(60);
		expect(item().stock).toBe(3);
	});
});

describe("gifts of a banned sender", () => {
	const actor = adminServiceActor("staff");

	it("are voided once, so nothing can be redeemed or reclaimed after an unban", async () => {
		const code = await buy();
		const summary = await banUser({ actor, targetId: "sender", reason: "test" });
		expect(summary.giftsCancelled).toBe(1);
		expect(tables.shopGift[0]?.canceledAt).toBeInstanceOf(Date);
		expect(item().stock).toBe(5);
		expect(balance("sender")).toBe(0);

		await unbanUser({ actor, targetId: "sender" });
		await expect(redeem(code)).rejects.toThrow(gifts.unusableCodeMessage);
		await expect(cancel()).rejects.toThrow("can't be canceled");
		expect(balance("sender")).toBe(0);
		expect(item().stock).toBe(5);
		expect(tables.creditTransaction.filter((row) => row.type === "REFUNDED")).toHaveLength(0);
	});

	it("leaves a redeemed gift with its receiver", async () => {
		await redeem(await buy());
		const summary = await banUser({ actor, targetId: "sender", reason: "test" });
		expect(summary.giftsCancelled).toBe(0);
		expect(tables.shopOrder[0]?.status).toBe("PENDING");
		expect(item().stock).toBe(3);
	});
});

describe("refundOrder", () => {
	const actor = { id: "staff", actorType: "ADMIN" as const };

	it("pays the sender back for a gift order, never the receiver", async () => {
		const { orderId } = await redeem(await buy());
		await refundOrder(orderId, actor);
		expect(balance("sender")).toBe(100);
		expect(balance("friend")).toBe(100);
		expect(tables.creditTransaction.at(-1)).toMatchObject({ userId: "sender", amount: 40 });
		expect(item().stock).toBe(5);
	});

	it("still pays the buyer for a normal order", async () => {
		tables.shopOrder.push({
			id: "plain",
			userId: "friend",
			itemId: "sticker",
			quantity: 1,
			creditsSpent: 20,
			status: "PENDING"
		});
		await refundOrder("plain", actor);
		expect(balance("friend")).toBe(120);
		expect(balance("sender")).toBe(100);
	});
});

describe("gift codes", () => {
	it("shows the sender a waiting code and keeps it out of every record", async () => {
		const code = await buy();
		const [listed] = await gifts.listSentGifts("sender");
		expect(listed).toMatchObject({ code, state: "waiting", itemName: "Stickers" });

		await redeem(code);
		expect((await gifts.listSentGifts("sender"))[0]).toMatchObject({
			code: null,
			state: "redeemed"
		});

		const written = JSON.stringify([
			tables.audit,
			tables.creditTransaction,
			tables.shopOrder,
			tables.shopGift
		]);
		for (const secret of [code, code.replaceAll("-", "")]) {
			expect(written).not.toContain(secret);
		}
		expect(tables.audit.map((entry) => entry.action)).toEqual([
			"CREDITS_SPENT",
			"GIFT_CREATED",
			"GIFT_REDEEMED"
		]);
	});
});
