import { describe, expect, test } from 'bun:test';
import {
	hiddenInRegionMessage,
	noRegionMessage,
	purchaseRefusal,
	resolveItemPrice
} from './shop-pricing';

const rows = [
	{ region: 'in', price: 45, hidden: false },
	{ region: 'us', price: null, hidden: true },
	{ region: 'other', price: 80, hidden: false },
	{ region: 'ca', price: null, hidden: false }
];

describe('resolveItemPrice', () => {
	test('has no price without a region', () => {
		expect(resolveItemPrice(60, rows, null)).toEqual({ status: 'noRegion' });
	});

	test('hides the item in a hidden region', () => {
		expect(resolveItemPrice(60, rows, 'us')).toEqual({ status: 'hidden' });
	});

	test('uses the override price', () => {
		expect(resolveItemPrice(60, rows, 'in')).toEqual({ status: 'priced', price: 45, region: 'in' });
	});

	test('falls back to the base price without a row or with a null price', () => {
		expect(resolveItemPrice(60, rows, 'gb')).toEqual({ status: 'priced', price: 60, region: 'gb' });
		expect(resolveItemPrice(60, rows, 'ca')).toEqual({ status: 'priced', price: 60, region: 'ca' });
	});

	test('lets the other bucket carry an override', () => {
		expect(resolveItemPrice(60, rows, 'other')).toEqual({
			status: 'priced',
			price: 80,
			region: 'other'
		});
	});

	test('keeps a free override of zero', () => {
		expect(resolveItemPrice(60, [{ region: 'eu', price: 0, hidden: false }], 'eu')).toEqual({
			status: 'priced',
			price: 0,
			region: 'eu'
		});
	});
});

describe('purchaseRefusal', () => {
	test('refuses without a region', () => {
		expect(purchaseRefusal({ status: 'noRegion' })).toEqual({
			code: 'no_region',
			message: noRegionMessage
		});
	});

	test('refuses hidden items', () => {
		expect(purchaseRefusal({ status: 'hidden' })).toEqual({
			code: 'hidden_in_region',
			message: hiddenInRegionMessage
		});
	});

	test('allows priced items', () => {
		expect(purchaseRefusal({ status: 'priced', price: 5, region: 'us' })).toBeNull();
	});
});
