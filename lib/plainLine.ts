const longest = 120;

const mostRead = 2000;

// written like an address, so "a 4 wheel drive" stays as it is
const streetName =
	/\b\d{1,5}[A-Za-z]?\s(?:\p{Lu}[\p{L}'.-]{0,30}\s){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Boulevard|Blvd|Crescent|Terrace|Highway|Hwy)\b\.?/gu;
const phoneNumber = /\+\d[\d\s().-]{7,20}\d|(?<!\d)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g;

function shorten(text: string, limit: number): string {
	const letters = [...text];
	if (letters.length <= limit) return text;
	const short = letters.slice(0, limit - 3).join('');
	return `${short.replace(/\s+\S{0,20}$/, '').trimEnd()}...`;
}

// one line that can't open a section of its own
export function oneLine(raw: string | null | undefined, limit = longest): string {
	const text = (raw ?? '')
		.slice(0, mostRead)
		.normalize('NFKC')
		.replace(/\p{Cf}/gu, '')
		.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
		.replace(/[\u2012-\u2015]/g, '-')
		.replace(/[[{]/g, '(')
		.replace(/[\]}]/g, ')')
		.trim();
	return shorten(text, limit);
}

function hidePrivate(text: string): string {
	return text
		.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '(link removed)')
		.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '(email removed)')
		.replace(phoneNumber, '(number removed)')
		.replace(streetName, '(address removed)');
}

export function plainLine(raw: string | null | undefined, limit = longest): string {
	const text = (raw ?? '')
		.slice(0, mostRead)
		.normalize('NFKC')
		.replace(/\p{Cf}/gu, '')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/<@[^>]*>/g, ' ')
		.replace(/<\/?[a-z][^>]*>/gi, ' ');
	// markup can sit beside a link or inside it, so look before and after it goes
	const plain = hidePrivate(hidePrivate(text).replace(/[*`~|\\]+/g, ''));
	return oneLine(plain.replace(/^[#>\s-]+/, ''), limit);
}
