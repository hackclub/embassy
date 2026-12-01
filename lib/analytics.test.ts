import { describe, expect, it } from "bun:test";
import {
	addDays,
	buildFunnel,
	changeLabel,
	dailyCounts,
	lastDayKeys,
	median,
	percentLabel,
	share,
	startOfDay
} from "./analytics";

const now = new Date("2026-03-15T18:30:00Z");

describe("lastDayKeys", () => {
	it("ends on the current utc day", () => {
		const keys = lastDayKeys(3, now);
		expect(keys).toEqual(["2026-03-13", "2026-03-14", "2026-03-15"]);
	});

	it("crosses a month boundary", () => {
		const keys = lastDayKeys(3, new Date("2026-03-01T00:10:00Z"));
		expect(keys).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
	});
});

describe("dailyCounts", () => {
	const keys = lastDayKeys(3, now);

	it("fills days with no rows", () => {
		expect(dailyCounts([], keys)).toEqual([
			{ day: "2026-03-13", count: 0 },
			{ day: "2026-03-14", count: 0 },
			{ day: "2026-03-15", count: 0 }
		]);
	});

	it("groups rows by utc day and drops rows outside the window", () => {
		const dates = [
			new Date("2026-03-13T01:00:00Z"),
			new Date("2026-03-13T23:59:00Z"),
			new Date("2026-03-15T02:00:00Z"),
			new Date("2026-02-01T02:00:00Z")
		];
		expect(dailyCounts(dates, keys)).toEqual([
			{ day: "2026-03-13", count: 2 },
			{ day: "2026-03-14", count: 0 },
			{ day: "2026-03-15", count: 1 }
		]);
	});
});

describe("startOfDay and addDays", () => {
	it("truncates to midnight utc", () => {
		expect(startOfDay(now).toISOString()).toBe("2026-03-15T00:00:00.000Z");
	});

	it("moves backwards across a month", () => {
		expect(startOfDay(addDays(startOfDay(now), -30)).toISOString()).toBe(
			"2026-02-13T00:00:00.000Z"
		);
	});
});

describe("share and percentLabel", () => {
	it("clamps and handles empty totals", () => {
		expect(share(5, 0)).toBe(0);
		expect(share(9, 10)).toBeCloseTo(0.9);
		expect(share(11, 10)).toBe(1);
		expect(percentLabel(1, 3)).toBe("33%");
		expect(percentLabel(0, 0)).toBe("–");
	});
});

describe("changeLabel", () => {
	it("reads as a month on month change", () => {
		expect(changeLabel(120, 100)).toBe("+20% on last month");
		expect(changeLabel(80, 100)).toBe("-20% on last month");
		expect(changeLabel(100, 100)).toBe("flat on last month");
	});

	it("has nothing to compare against at zero", () => {
		expect(changeLabel(4, 0)).toBe("new this month");
		expect(changeLabel(0, 0)).toBeNull();
	});
});

describe("median", () => {
	it("handles odd and even counts", () => {
		expect(median([3, 1, 2])).toBe(2);
		expect(median([4, 1, 3, 2])).toBe(2.5);
		expect(median([])).toBeNull();
	});
});

describe("buildFunnel", () => {
	it("measures each step against the start and the step before", () => {
		const steps = buildFunnel([
			{ label: "signed up", count: 100 },
			{ label: "charged", count: 50 },
			{ label: "shipped", count: 25 }
		]);
		expect(steps[0]).toEqual({
			label: "signed up",
			count: 100,
			share: 1,
			stepShare: 1
		});
		const shares = steps.map((step) => [step.share, step.stepShare]);
		expect(shares[1]?.[0]).toBeCloseTo(0.5);
		expect(shares[1]?.[1]).toBeCloseTo(0.5);
		expect(shares[2]?.[0]).toBeCloseTo(0.25);
		expect(shares[2]?.[1]).toBeCloseTo(0.5);
	});

	it("does not divide by zero on an empty funnel", () => {
		expect(buildFunnel([{ label: "signed up", count: 0 }])).toEqual([
			{ label: "signed up", count: 0, share: 0, stepShare: 1 }
		]);
	});
});
