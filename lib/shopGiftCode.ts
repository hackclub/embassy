export const giftMaxMessageLength = 140;
export const giftMaxOpen = 10;

const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const codeLength = 12;
const codePattern = new RegExp(`^[${alphabet}]{${codeLength}}$`);
// bytes at or above this would favour the first letters of the alphabet
const unbiasedLimit = 256 - (256 % alphabet.length);

export function newShopGiftCode(): string {
	let code = "";
	while (code.length < codeLength) {
		for (const byte of crypto.getRandomValues(new Uint8Array(codeLength))) {
			if (byte >= unbiasedLimit || code.length === codeLength) continue;
			code += alphabet[byte % alphabet.length];
		}
	}
	return code;
}

export function normalizeShopGiftCode(input: string): string | null {
	const code = input.replace(/[\s-]/g, "").toUpperCase();
	return codePattern.test(code) ? code : null;
}

export function formatShopGiftCode(code: string): string {
	return code.match(/.{1,4}/g)?.join("-") ?? "";
}
