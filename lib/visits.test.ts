import { describe, expect, it } from "bun:test";
import {
	isShopPath,
	normalizeVisitPath,
	normalizeVisitorId
} from "./visits";

describe("normalizeVisitPath", () => {
	it("keeps page paths and drops query and hash", () => {
		expect(normalizeVisitPath("/me/shop?item=passport#buy")).toBe("/me/shop");
		expect(normalizeVisitPath("/")).toBe("/");
	});

	it("drops admin, api and auth paths", () => {
		expect(normalizeVisitPath("/admin/analytics")).toBeNull();
		expect(normalizeVisitPath("/api/visits")).toBeNull();
		expect(normalizeVisitPath("/auth/signin")).toBeNull();
		expect(normalizeVisitPath("/recipient/abc")).toBeNull();
	});

	it("never keeps a gift code path", () => {
		expect(normalizeVisitPath("/me/gift/ABCD-EFGH-JKMN")).toBeNull();
		expect(normalizeVisitPath("/me/gift")).toBe("/me/gift");
	});

	it("drops assets, relative paths and junk", () => {
		expect(normalizeVisitPath("/logo.png")).toBeNull();
		expect(normalizeVisitPath("me/shop")).toBeNull();
		expect(normalizeVisitPath(null)).toBeNull();
		expect(normalizeVisitPath(`/${"a".repeat(220)}`)).toBeNull();
	});
});

describe("isShopPath", () => {
	it("matches the shop and its subpaths only", () => {
		expect(isShopPath("/me/shop")).toBe(true);
		expect(isShopPath("/me/shop/checkout")).toBe(true);
		expect(isShopPath("/me")).toBe(false);
		expect(isShopPath("/me/shopping")).toBe(false);
	});
});

describe("normalizeVisitorId", () => {
	it("accepts a uuid and rejects anything else", () => {
		const id = "5f0a3f7e-1d2c-4a5b-8c9d-0e1f2a3b4c5d";
		expect(normalizeVisitorId(id)).toBe(id);
		expect(normalizeVisitorId("not-a-uuid")).toBeNull();
		expect(normalizeVisitorId("")).toBeNull();
	});
});
