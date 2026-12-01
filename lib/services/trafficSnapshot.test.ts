import { describe, expect, it } from "bun:test";
import { buildTrafficSnapshot, describeShopConversion } from "./trafficSnapshot";
import type { TrafficInputs } from "./trafficQuery";

function makeInputs(overrides: Partial<TrafficInputs> = {}): TrafficInputs {
	const base: TrafficInputs = {
		now: new Date("2026-11-17T09:00:00Z"),
		start: new Date("2026-10-18T00:00:00Z"),
		recentStart: new Date("2026-11-10T00:00:00Z"),
		daily: [
			{ day: "2026-11-16", views: 12, visitors: 5 },
			{ day: "2026-01-01", views: 99, visitors: 99 }
		],
		totals: [{ views: 120, visitors: 40 }],
		recent: [{ views: 60, visitors: 20 }],
		pages: [
			{ path: "/", views: 70, visitors: 30 },
			{ path: "/me/shop", views: 20, visitors: 9 }
		],
		shop: [{ views: 20, visitors: 9 }],
		funnel: [
			{
				shopVisitors: 9,
				buyers: 3,
				orders: 4,
				fulfilledOrders: 2,
				fulfilledBuyers: 2
			}
		]
	};

	return { ...base, ...overrides };
}

describe("buildTrafficSnapshot", () => {
	it("fills every day in the window and drops rows outside it", () => {
		const snapshot = buildTrafficSnapshot(makeInputs());
		expect(snapshot.series.views).toHaveLength(snapshot.windowDays);
		expect(snapshot.series.views.at(-2)).toEqual({
			day: "2026-11-16",
			count: 12
		});
		expect(snapshot.series.visitors.at(-2)?.count).toBe(5);
		expect(snapshot.series.views.some((point) => point.count === 99)).toBe(false);
	});

	it("builds the site to shop funnel", () => {
		const snapshot = buildTrafficSnapshot(makeInputs());
		expect(snapshot.funnel.map((step) => step.count)).toEqual([40, 9, 3, 2]);
		expect(snapshot.funnel[2]?.share).toBeCloseTo(3 / 40);
		expect(snapshot.funnel[3]?.stepShare).toBeCloseTo(2 / 3);
	});

	it("handles a window with no visits at all", () => {
		const snapshot = buildTrafficSnapshot(
			makeInputs({
				daily: [],
				totals: [],
				recent: [],
				pages: [],
				shop: [],
				funnel: []
			})
		);
		expect(snapshot.visitorsInWindow).toBe(0);
		expect(snapshot.series.views.every((point) => point.count === 0)).toBe(true);
		expect(snapshot.funnel.every((step) => step.count === 0)).toBe(true);
		expect(describeShopConversion(snapshot)).toContain("Nobody has opened the shop");
	});

	it("describes shop conversion in words", () => {
		const snapshot = buildTrafficSnapshot(makeInputs());
		expect(describeShopConversion(snapshot)).toContain(
			"4 orders from 9 shop visitors, 2 already sent"
		);
	});
});
