import { describe, expect, it } from "bun:test";
import { itemNeedsShipping, normalizePhoneNumber, pickShippingPhone } from "./phone-number";

describe("normalizePhoneNumber", () => {
	it("accepts common formats and trims whitespace", () => {
		expect(normalizePhoneNumber("  +1 (415) 555-0132 ")).toBe("+1 (415) 555-0132");
		expect(normalizePhoneNumber("020 7946 0958")).toBe("020 7946 0958");
		expect(normalizePhoneNumber("+44.20.7946.0958")).toBe("+44.20.7946.0958");
	});

	it("rejects empty, missing and non-string input", () => {
		expect(normalizePhoneNumber("")).toBeNull();
		expect(normalizePhoneNumber("   ")).toBeNull();
		expect(normalizePhoneNumber(null)).toBeNull();
		expect(normalizePhoneNumber(undefined)).toBeNull();
	});

	it("rejects letters and stray symbols", () => {
		expect(normalizePhoneNumber("call me maybe")).toBeNull();
		expect(normalizePhoneNumber("555-0132 ext 4")).toBeNull();
		expect(normalizePhoneNumber("555#0132999")).toBeNull();
	});

	it("rejects a plus that is not leading", () => {
		expect(normalizePhoneNumber("1+4155550132")).toBeNull();
	});

	it("enforces 7 to 20 digits", () => {
		expect(normalizePhoneNumber("123456")).toBeNull();
		expect(normalizePhoneNumber("1234567")).toBe("1234567");
		expect(normalizePhoneNumber("12345678901234567890")).toBe("12345678901234567890");
		expect(normalizePhoneNumber("123456789012345678901")).toBeNull();
	});
});

describe("itemNeedsShipping", () => {
	it("is false for passports and grants", () => {
		expect(itemNeedsShipping({ category: "passport", grantAmountCents: null })).toBe(false);
		expect(itemNeedsShipping({ category: null, grantAmountCents: 2500 })).toBe(false);
	});

	it("is true for ordinary items", () => {
		expect(itemNeedsShipping({ category: "stickers", grantAmountCents: null })).toBe(true);
		expect(itemNeedsShipping({ category: null, grantAmountCents: null })).toBe(true);
	});
});

describe("pickShippingPhone", () => {
	it("uses a valid submitted number and flags a change", () => {
		expect(pickShippingPhone("+1 415 555 0132", null)).toEqual({
			ok: true,
			phoneNumber: "+1 415 555 0132",
			changed: true
		});
		expect(pickShippingPhone("+1 415 555 0132", "+1 415 555 0132")).toMatchObject({
			changed: false
		});
	});

	it("falls back to the stored number when nothing is submitted", () => {
		expect(pickShippingPhone("", "020 7946 0958")).toEqual({
			ok: true,
			phoneNumber: "020 7946 0958",
			changed: false
		});
		expect(pickShippingPhone(null, "020 7946 0958")).toMatchObject({ ok: true });
	});

	it("rejects an invalid submission even when a number is stored", () => {
		expect(pickShippingPhone("nope", "020 7946 0958")).toMatchObject({ ok: false });
	});

	it("rejects when there is nothing usable", () => {
		expect(pickShippingPhone("", null)).toMatchObject({ ok: false });
		expect(pickShippingPhone(undefined, "abc")).toMatchObject({ ok: false });
	});
});
