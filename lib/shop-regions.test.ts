import { describe, expect, test } from 'bun:test';
import { isShopRegion, regionForCountry, shopRegionLabels, shopRegions } from './shop-regions';

describe('regionForCountry', () => {
	test('maps iso alpha-2 codes', () => {
		expect(regionForCountry('US')).toBe('us');
		expect(regionForCountry('ca')).toBe('ca');
		expect(regionForCountry('GB')).toBe('gb');
		expect(regionForCountry('IN')).toBe('in');
		expect(regionForCountry('DE')).toBe('eu');
		expect(regionForCountry('NZ')).toBe('au');
	});

	test('maps iso alpha-3 codes', () => {
		expect(regionForCountry('USA')).toBe('us');
		expect(regionForCountry('GBR')).toBe('gb');
		expect(regionForCountry('AUS')).toBe('au');
		expect(regionForCountry('NZL')).toBe('au');
		expect(regionForCountry('FRA')).toBe('eu');
	});

	test('maps english names ignoring case, accents and spacing', () => {
		expect(regionForCountry('United States')).toBe('us');
		expect(regionForCountry('  united   kingdom ')).toBe('gb');
		expect(regionForCountry('Germany')).toBe('eu');
		expect(regionForCountry('New Zealand')).toBe('au');
		expect(regionForCountry('Czech Republic')).toBe('eu');
		expect(regionForCountry('The Netherlands')).toBe('eu');
		expect(regionForCountry('Côte d’Ivoire')).toBe('other');
	});

	test('covers all 27 member states', () => {
		const memberCodes = [
			'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
			'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'
		];
		expect(memberCodes).toHaveLength(27);
		for (const code of memberCodes) expect(regionForCountry(code)).toBe('eu');
	});

	test('puts unknown but present countries in other', () => {
		expect(regionForCountry('JP')).toBe('other');
		expect(regionForCountry('Brazil')).toBe('other');
		expect(regionForCountry('Norway')).toBe('other');
	});

	test('returns null when there is no country', () => {
		expect(regionForCountry(null)).toBeNull();
		expect(regionForCountry(undefined)).toBeNull();
		expect(regionForCountry('')).toBeNull();
		expect(regionForCountry('   ')).toBeNull();
	});
});

describe('region list', () => {
	test('has a label for every region', () => {
		for (const region of shopRegions) expect(shopRegionLabels[region].length).toBeGreaterThan(0);
	});

	test('isShopRegion only accepts listed regions', () => {
		expect(isShopRegion('eu')).toBe(true);
		expect(isShopRegion('other')).toBe(true);
		expect(isShopRegion('mars')).toBe(false);
	});
});
