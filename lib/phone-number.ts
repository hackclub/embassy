const allowedCharacters = /^\+?[\d\s\-().]+$/;
const minDigits = 7;
const maxDigits = 20;

export function normalizePhoneNumber(raw: string | null | undefined): string | null {
	if (typeof raw !== "string") return null;
	const trimmed = raw.trim().replace(/\s+/g, " ");
	if (!trimmed || !allowedCharacters.test(trimmed)) return null;
	if (trimmed.indexOf("+") > 0) return null;
	const digitCount = trimmed.replace(/\D/g, "").length;
	if (digitCount < minDigits || digitCount > maxDigits) return null;
	return trimmed;
}

export function itemNeedsShipping(item: {
	category: string | null;
	grantAmountCents: number | null;
}): boolean {
	return item.category !== "passport" && item.grantAmountCents == null;
}

export type ShippingPhoneChoice =
	| { ok: true; phoneNumber: string; changed: boolean }
	| { ok: false; error: string };

export function pickShippingPhone(
	submitted: string | null | undefined,
	stored: string | null | undefined
): ShippingPhoneChoice {
	const submittedText = typeof submitted === "string" ? submitted.trim() : "";
	if (submittedText) {
		const phoneNumber = normalizePhoneNumber(submittedText);
		if (!phoneNumber) {
			return {
				ok: false,
				error: "Enter a phone number with 7 to 20 digits, like +1 415 555 0132."
			};
		}
		return { ok: true, phoneNumber, changed: phoneNumber !== stored };
	}
	const storedNumber = normalizePhoneNumber(stored);
	if (storedNumber) return { ok: true, phoneNumber: storedNumber, changed: false };
	return { ok: false, error: "Add a phone number so the courier can reach you." };
}
