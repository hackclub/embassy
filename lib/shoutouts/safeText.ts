import { escapeMrkdwn } from '@/lib/slack';
import { containsOffensiveWord } from '@/lib/wordCheck';

const hiddenCharacters = /[\u00ad\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const emailPattern = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const phonePattern = /\+?\d[\d\s().-]{5,}\d/g;
const minPhoneDigits = 7;

export function flattenText(value: string): string {
	return value
		.replace(hiddenCharacters, '')
		.replace(/[\s\p{Cc}]+/gu, ' ')
		.trim();
}

export function isUnfitToRepeat(value: string): boolean {
	const plain = value.replace(/\p{Cf}/gu, '');
	const hasPhone = (plain.match(phonePattern) ?? []).some(
		(match) => match.replace(/\D/g, '').length >= minPhoneDigits
	);
	return hasPhone || emailPattern.test(plain) || containsOffensiveWord(plain);
}

export function truncateText(value: string, limit: number): string {
	const characters = Array.from(value);
	if (characters.length <= limit) return value;
	return `${characters
		.slice(0, limit - 1)
		.join('')
		.trimEnd()}…`;
}

// the zero width space keeps both slack and parseBroadcastMentions from seeing @channel
export function escapeMakerText(value: string): string {
	return escapeMrkdwn(value).replaceAll('@', '@\u200b');
}
