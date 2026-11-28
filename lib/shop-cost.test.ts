import { describe, expect, test } from 'bun:test';
import {
	centsToDollarsInput,
	checkStampCost,
	costPerStampCents,
	parseCostDollars,
	resolveInternalCost,
	worstStampCheck
} from './shop-cost';

describe('resolveInternalCost', () => {
	const rows = [{ region: 'in', costCents: 900 }, { region: 'ca', costCents: null }];

	test('prefers the region override', () => {
		expect(resolveInternalCost({ costCents: 500 }, rows, 'in')).toBe(900);
	});

	test('falls back to the item cost', () => {
		expect(resolveInternalCost({ costCents: 500 }, rows, 'ca')).toBe(500);
		expect(resolveInternalCost({ costCents: 500 }, rows, 'us')).toBe(500);
		expect(resolveInternalCost({ costCents: 500 }, rows, null)).toBe(500);
	});

	test('is null when nothing is set', () => {
		expect(resolveInternalCost({ costCents: null }, rows, 'us')).toBeNull();
	});
});

describe('stamp cost check', () => {
	test('computes cost per stamp', () => {
		expect(costPerStampCents(450, 10)).toBe(45);
		expect(costPerStampCents(null, 10)).toBeNull();
		expect(costPerStampCents(450, 0)).toBeNull();
	});

	test('flags costs over the normal rate and the zine ceiling', () => {
		expect(checkStampCost(450, 10)).toBe('ok');
		expect(checkStampCost(460, 10)).toBe('overNormal');
		expect(checkStampCost(500, 10)).toBe('overNormal');
		expect(checkStampCost(510, 10)).toBe('overZine');
		expect(checkStampCost(null, 10)).toBe('unknown');
	});

	test('takes the worst region into account', () => {
		const item = { costCents: 400, price: 10 };
		expect(worstStampCheck(item, [])).toBe('ok');
		expect(worstStampCheck(item, [{ region: 'in', costCents: 700, price: null }])).toBe('overZine');
		expect(worstStampCheck({ costCents: null, price: 10 }, [])).toBe('unknown');
	});
});

describe('parseCostDollars', () => {
	test('parses dollars into cents', () => {
		expect(parseCostDollars('4.5')).toBe(450);
		expect(parseCostDollars('$12')).toBe(1200);
		expect(parseCostDollars('')).toBeNull();
	});

	test('rejects negatives, junk and absurd values', () => {
		expect(parseCostDollars('-1')).toBe('invalid');
		expect(parseCostDollars('abc')).toBe('invalid');
		expect(parseCostDollars('1.234')).toBe('invalid');
		expect(parseCostDollars('20000')).toBe('invalid');
	});
});

describe('centsToDollarsInput', () => {
	test('formats cents for a form field', () => {
		expect(centsToDollarsInput(450)).toBe('4.50');
		expect(centsToDollarsInput(null)).toBe('');
	});
});
