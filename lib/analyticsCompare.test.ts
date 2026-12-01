import { describe, expect, it } from "bun:test";
import { compareLastTwoWeeks, niceCeiling, runningTotals, weekdayTotals } from "./analyticsCompare";

function pointsFrom(counts: number[], start = "2026-03-02") {
	const first = new Date(`${start}T00:00:00Z`).getTime();
	return counts.map((count, index) => ({
		day: new Date(first + index * 86_400_000).toISOString().slice(0, 10),
		count
	}));
}

describe("runningTotals", () => {
	it("accumulates day by day", () => {
		expect(runningTotals(pointsFrom([1, 0, 3])).map((point) => point.count)).toEqual([1, 1, 4]);
	});
});

describe("niceCeiling", () => {
	it("rounds up to a readable axis top", () => {
		expect(niceCeiling(0)).toBe(4);
		expect(niceCeiling(7)).toBe(10);
		expect(niceCeiling(15)).toBe(20);
		expect(niceCeiling(21)).toBe(25);
		expect(niceCeiling(480)).toBe(500);
		expect(niceCeiling(1000)).toBe(1000);
	});
});

describe("compareLastTwoWeeks", () => {
	it("compares the last seven days with the seven before", () => {
		const points = pointsFrom([...Array(7).fill(1), ...Array(7).fill(2)]);
		expect(compareLastTwoWeeks(points)).toEqual({
			current: 14,
			previous: 7,
			change: "+100%",
			direction: "up"
		});
	});

	it("calls growth from zero new instead of infinite", () => {
		const points = pointsFrom([...Array(7).fill(0), 3, ...Array(6).fill(0)]);
		expect(compareLastTwoWeeks(points).change).toBe("new");
	});

	it("reports a drop and no change", () => {
		expect(compareLastTwoWeeks(pointsFrom([...Array(7).fill(2), ...Array(7).fill(1)])).change).toBe(
			"-50%"
		);
		expect(compareLastTwoWeeks(pointsFrom(Array(14).fill(0))).direction).toBe("flat");
	});
});

describe("weekdayTotals", () => {
	it("buckets by utc weekday starting monday", () => {
		// 2026-03-02 is a monday
		const totals = weekdayTotals(pointsFrom([1, 2, 3, 4, 5, 6, 7, 10]));
		expect(totals).toEqual([11, 2, 3, 4, 5, 6, 7]);
	});
});
