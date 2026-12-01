import { describe, expect, it } from "bun:test";
import {
	addMonths,
	buildCohorts,
	formatMonthLabel,
	lastMonthKeys,
	monthKey,
	startOfMonth
} from "./userCohorts";

const now = new Date("2026-11-17T12:00:00Z");

describe("month helpers", () => {
	it("keys a date to its utc month", () => {
		expect(monthKey(new Date("2026-11-03T23:59:00Z"))).toBe("2026-11");
	});

	it("truncates to the first of the month", () => {
		expect(startOfMonth(now).toISOString()).toBe("2026-11-01T00:00:00.000Z");
	});

	it("steps across a year boundary", () => {
		expect(addMonths(new Date("2026-01-15T00:00:00Z"), -2).toISOString()).toBe(
			"2025-11-01T00:00:00.000Z"
		);
	});

	it("lists the last months including the current one", () => {
		expect(lastMonthKeys(3, now)).toEqual(["2026-09", "2026-10", "2026-11"]);
	});

	it("labels months for display", () => {
		expect(formatMonthLabel("2026-11")).toMatch(/Nov/);
	});
});

describe("buildCohorts", () => {
	const months = lastMonthKeys(3, now);
	const users = [
		{ id: "a", createdAt: new Date("2026-09-05T10:00:00Z") },
		{ id: "b", createdAt: new Date("2026-09-20T10:00:00Z") },
		{ id: "c", createdAt: new Date("2026-11-02T10:00:00Z") }
	];

	it("counts who logged time and who submitted per signup month", () => {
		const cohorts = buildCohorts(
			users,
			new Set(["a", "c"]),
			new Set(["b"]),
			months
		);
		expect(cohorts).toEqual([
			{ month: "2026-09", joined: 2, loggedRecently: 1, submitted: 1 },
			{ month: "2026-10", joined: 0, loggedRecently: 0, submitted: 0 },
			{ month: "2026-11", joined: 1, loggedRecently: 1, submitted: 0 }
		]);
	});

	it("ignores users outside the requested months", () => {
		const old = { id: "old", createdAt: new Date("2026-01-01T00:00:00Z") };
		const cohorts = buildCohorts([old], new Set([]), new Set([]), months);
		expect(cohorts.map((row) => row.joined)).toEqual([0, 0, 0]);
	});
});