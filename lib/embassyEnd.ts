// the last day of embassy, a utc day. change it here when embassy is extended
export const embassyEnd = '2027-02-07';

// "February 7th"
export function embassyEndText(day = embassyEnd): string {
	const date = new Date(day);
	const month = date.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
	const number = date.getUTCDate();
	const teen = number > 10 && number < 14;
	const ending = teen ? 'th' : (['th', 'st', 'nd', 'rd'][number % 10] ?? 'th');
	return `${month} ${number}${ending}`;
}
