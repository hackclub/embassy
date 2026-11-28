import { describe, expect, test } from 'bun:test';
import {
	dropBlankRegionRows,
	regionalPriceFormError,
	regionalPriceListSchema,
	regionalPricesFromForm,
	regionalPricesSchema,
	toRegionRows
} from './shop-region-input';

function formWith(values: Record<string, string>): FormData {
	const formData = new FormData();
	for (const [key, value] of Object.entries(values)) formData.set(key, value);
	return formData;
}

describe('regionalPricesSchema', () => {
	test('drops rows that are blank and not hidden', () => {
		const parsed = regionalPricesSchema.parse([
			{ region: 'us', price: null, hidden: false },
			{ region: 'in', price: 45, hidden: false },
			{ region: 'ca', price: null, hidden: true }
		]);
		expect(parsed).toEqual([
			{ region: 'in', price: 45, hidden: false },
			{ region: 'ca', price: null, hidden: true }
		]);
	});

	test('rejects unknown regions, zero, negatives, fractions and duplicates', () => {
		expect(regionalPricesSchema.safeParse([{ region: 'mars', price: 1, hidden: false }]).success).toBe(false);
		expect(regionalPricesSchema.safeParse([{ region: 'us', price: -1, hidden: false }]).success).toBe(false);
		expect(regionalPricesSchema.safeParse([{ region: 'us', price: 0, hidden: false }]).success).toBe(false);
		expect(regionalPricesSchema.safeParse([{ region: 'us', price: 1.5, hidden: false }]).success).toBe(false);
		expect(
			regionalPricesSchema.safeParse([
				{ region: 'us', price: 1, hidden: false },
				{ region: 'us', price: 2, hidden: false }
			]).success
		).toBe(false);
	});

	test('treats hidden as optional in the list schema', () => {
		expect(regionalPriceListSchema.parse([{ region: 'gb', price: 3 }])).toEqual([
			{ region: 'gb', price: 3, hidden: false }
		]);
	});
});

describe('regionalPricesFromForm', () => {
	test('reads one row per region', () => {
		const rows = regionalPricesFromForm(
			formWith({ regionPrice_in: ' 45 ', regionHidden_us: 'on', regionPrice_eu: '' })
		);
		expect(rows).toHaveLength(7);
		expect(rows.find((row) => row.region === 'in')).toEqual({ region: 'in', price: 45, hidden: false });
		expect(rows.find((row) => row.region === 'us')).toEqual({ region: 'us', price: null, hidden: true });
		expect(rows.find((row) => row.region === 'eu')).toEqual({ region: 'eu', price: null, hidden: false });
	});

	test('survives the schema and keeps only real overrides', () => {
		const parsed = regionalPricesSchema.parse(
			regionalPricesFromForm(formWith({ regionPrice_in: '45', regionHidden_us: 'on' }))
		);
		expect(parsed.map((row) => row.region).sort()).toEqual(['in', 'us']);
	});
});

describe('regionalPriceFormError', () => {
	test('accepts blanks and whole numbers', () => {
		expect(regionalPriceFormError(formWith({ regionPrice_in: '45' }))).toBeUndefined();
	});

	test('flags fractions, negatives and text', () => {
		expect(regionalPriceFormError(formWith({ regionPrice_in: '1.5' }))).toBeDefined();
		expect(regionalPriceFormError(formWith({ regionPrice_in: '-2' }))).toBeDefined();
		expect(regionalPriceFormError(formWith({ regionPrice_in: '0' }))).toBeDefined();
		expect(regionalPriceFormError(formWith({ regionPrice_in: 'abc' }))).toBeDefined();
	});
});

describe('toRegionRows', () => {
	test('skips rows with a region that is no longer listed', () => {
		expect(
			toRegionRows([
				{ region: 'in', price: 1, hidden: false },
				{ region: 'old', price: 2, hidden: false }
			])
		).toEqual([{ region: 'in', price: 1, hidden: false }]);
	});
});

describe('dropBlankRegionRows', () => {
	test('keeps priced and hidden rows only', () => {
		expect(
			dropBlankRegionRows([
				{ region: 'us', price: null, hidden: false },
				{ region: 'in', price: 0, hidden: false },
				{ region: 'ca', price: null, hidden: true }
			])
		).toEqual([
			{ region: 'in', price: 0, hidden: false },
			{ region: 'ca', price: null, hidden: true }
		]);
	});
});
