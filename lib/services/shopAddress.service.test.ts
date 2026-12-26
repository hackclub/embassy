import { beforeEach, describe, expect, it, mock } from "bun:test";

type Row = Record<string, unknown>;

const state = { orders: [] as Row[], country: "US" as string | null, writes: [] as Row[] };
const cookieNames: string[] = [];

const client = {
	$executeRaw: async () => 0,
	shopOrder: { findMany: async () => state.orders },
	user: {
		findUnique: async () => ({ addressCountry: state.country }),
		update: async ({ data }: { data: Row }) => {
			state.writes.push(data);
			return data;
		}
	}
};

mock.module("@/lib/prisma", () => ({
	prisma: { ...client, $transaction: (run: (tx: typeof client) => unknown) => run(client) }
}));
mock.module("@/lib/encryption", () => ({
	encryptPIIFields: async (data: Row) => data,
	decryptPIIFields: async (data: Row) => data,
	USER_PII_FIELDS: []
}));
mock.module("next/headers", () => ({
	cookies: async () => ({ set: (name: string) => cookieNames.push(name) })
}));
mock.module("./shop.service", () => ({ lockUserPurchases: async () => {} }));

const { saveHcaUserData } = await import("./shopAddress.service");

const item = {
	price: 10,
	regionPrices: [
		{ region: "in", price: 5, hidden: false },
		{ region: "eu", price: 20, hidden: false },
		{ region: "au", price: null, hidden: true }
	]
};
const order = { region: "us", creditsSpent: 20, quantity: 2, item };

const save = (addressCountry: string) =>
	saveHcaUserData("u1", { addressCountry, addressLine1: "1 Road", phoneNumber: "+1" });

beforeEach(() => {
	state.orders = [order];
	state.country = "US";
	state.writes = [];
	cookieNames.length = 0;
});

describe("saveHcaUserData", () => {
	it("keeps the old address when a waiting order costs more at the new one", async () => {
		expect(await save("France")).toEqual({ held: true });
		expect(state.writes).toEqual([{ phoneNumber: "+1" }]);
		expect(cookieNames).toEqual(["addressHeld"]);
	});

	it("keeps the old address when the item is not offered at the new one", async () => {
		expect(await save("Australia")).toEqual({ held: true });
	});

	it("allows the same or a cheaper region", async () => {
		for (const country of ["US", "Canada", "India"]) {
			expect(await save(country)).toEqual({ held: false });
		}
		expect(state.writes.every((write) => write.addressLine1 === "1 Road")).toBe(true);
	});

	it("compares an order without a region against what was paid", async () => {
		state.orders = [{ ...order, region: null }];
		expect(await save("France")).toEqual({ held: true });
		expect(await save("US")).toEqual({ held: false });
		state.country = null;
		expect(await save("India")).toEqual({ held: false });
	});

	it("keeps the old address when the new one has no country and an order is waiting", async () => {
		for (const addressCountry of [undefined, null, " "]) {
			state.writes = [];
			const result = await saveHcaUserData("u1", { addressCountry, addressLine1: "2 Road" });
			expect(result).toEqual({ held: true });
			expect(state.writes).toEqual([]);
		}
		state.orders = [];
		expect(await saveHcaUserData("u1", { addressLine1: "2 Road" })).toEqual({ held: false });
	});

	it("saves other details without looking at orders", async () => {
		expect(await saveHcaUserData("u1", { phoneNumber: "+2" })).toEqual({ held: false });
		expect(state.writes).toEqual([{ phoneNumber: "+2" }]);
	});

	it("saves freely with nothing waiting", async () => {
		state.orders = [];
		expect(await save("France")).toEqual({ held: false });
		expect(state.writes[0]).toMatchObject({ addressCountry: "France" });
	});
});
