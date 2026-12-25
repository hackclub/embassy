import { expect, test } from 'bun:test';
import { embassyEnd, embassyEndText } from './embassyEnd';

test('writes the last day the way people say it', () => {
	expect(embassyEnd).toBe('2027-02-07');
	expect(embassyEndText()).toBe('February 7th');
	for (const [day, text] of [
		['2027-01-01', 'January 1st'],
		['2027-01-02', 'January 2nd'],
		['2027-01-03', 'January 3rd'],
		['2027-01-11', 'January 11th'],
		['2027-01-22', 'January 22nd'],
		['2027-01-31', 'January 31st']
	] as const) {
		expect(embassyEndText(day)).toBe(text);
	}
});
