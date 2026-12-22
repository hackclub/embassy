import { describe, expect, it } from "bun:test";
import { formatShopGiftCode, newShopGiftCode, normalizeShopGiftCode } from "./shopGiftCode";

describe("shop gift codes", () => {
	it("draws 12 characters that cannot be mistaken for each other", () => {
		const codes = Array.from({ length: 200 }, newShopGiftCode);
		for (const code of codes) expect(code).toMatch(/^[2-9A-HJKMNP-Z]{12}$/);
		expect(new Set(codes).size).toBe(codes.length);
	});

	it("shows a code in groups of four", () => {
		expect(formatShopGiftCode("ABCDEFGHJKMN")).toBe("ABCD-EFGH-JKMN");
	});

	it("ignores case, spaces and dashes", () => {
		expect(normalizeShopGiftCode(" abcd-efgh jkmn ")).toBe("ABCDEFGHJKMN");
	});

	it("rejects wrong lengths and ambiguous characters", () => {
		for (const input of ["", "ABCD-EFGH-JKM", "ABCD-EFGH-JKMNP", "ABCD-EFGH-JKM0"]) {
			expect(normalizeShopGiftCode(input)).toBeNull();
		}
		for (const letter of "01OIL") {
			expect(normalizeShopGiftCode(`ABCDEFGHJKM${letter}`)).toBeNull();
		}
	});
});
