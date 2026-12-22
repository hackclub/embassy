import { describe, expect, it } from "bun:test";
import { redactTelemetry, redactTelemetryUrl } from "./sentry-redaction";

const code = "ABCD-EFGH-JKMN";

describe("gift code redaction", () => {
	it("hides the code in a gift url and keeps the gift page path", () => {
		expect(redactTelemetryUrl(`https://example.com/me/gift/${code}`)).toBe(
			"https://example.com/me/gift/[REDACTED]"
		);
		expect(redactTelemetryUrl("/me/gift")).toBe("/me/gift");
	});

	it("hides the code in free text and return paths", () => {
		const events = [
			{ message: `GET /me/gift/${code} failed` },
			{ next: `/me/gift/${code}` },
			{ url: `/api/auth/signin?callbackUrl=%2Fme%2Fgift%2F${code}` },
			{ message: `redirect to /signin?next=/me/gift/${code}` }
		];
		for (const event of events) {
			expect(JSON.stringify(redactTelemetry(event))).not.toContain(code);
		}
	});
});
