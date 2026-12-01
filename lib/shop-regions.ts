export const shopRegions = ['us', 'ca', 'gb', 'eu', 'in', 'au', 'other'] as const;

export type ShopRegion = (typeof shopRegions)[number];

export const shopRegionLabels: Record<ShopRegion, string> = {
	us: 'United States',
	ca: 'Canada',
	gb: 'United Kingdom',
	eu: 'European Union',
	in: 'India',
	au: 'Australia and New Zealand',
	other: 'Rest of the world'
};

export function isShopRegion(value: string): value is ShopRegion {
	return (shopRegions as readonly string[]).includes(value);
}

// code2, code3 and the common english names for each country we bucket
const countryRows: [ShopRegion, string[]][] = [
	['us', ['us', 'usa', 'united states', 'united states of america', 'america']],
	['ca', ['ca', 'can', 'canada']],
	[
		'gb',
		['gb', 'gbr', 'uk', 'united kingdom', 'great britain', 'britain', 'england', 'scotland', 'wales', 'northern ireland']
	],
	['in', ['in', 'ind', 'india']],
	['au', ['au', 'aus', 'australia', 'nz', 'nzl', 'new zealand']],
	['eu', ['at', 'aut', 'austria']],
	['eu', ['be', 'bel', 'belgium']],
	['eu', ['bg', 'bgr', 'bulgaria']],
	['eu', ['hr', 'hrv', 'croatia']],
	['eu', ['cy', 'cyp', 'cyprus']],
	['eu', ['cz', 'cze', 'czechia', 'czech republic']],
	['eu', ['dk', 'dnk', 'denmark']],
	['eu', ['ee', 'est', 'estonia']],
	['eu', ['fi', 'fin', 'finland']],
	['eu', ['fr', 'fra', 'france']],
	['eu', ['de', 'deu', 'germany', 'deutschland']],
	['eu', ['gr', 'grc', 'greece']],
	['eu', ['hu', 'hun', 'hungary']],
	['eu', ['ie', 'irl', 'ireland']],
	['eu', ['it', 'ita', 'italy']],
	['eu', ['lv', 'lva', 'latvia']],
	['eu', ['lt', 'ltu', 'lithuania']],
	['eu', ['lu', 'lux', 'luxembourg']],
	['eu', ['mt', 'mlt', 'malta']],
	['eu', ['nl', 'nld', 'netherlands', 'the netherlands', 'holland']],
	['eu', ['pl', 'pol', 'poland']],
	['eu', ['pt', 'prt', 'portugal']],
	['eu', ['ro', 'rou', 'romania']],
	['eu', ['sk', 'svk', 'slovakia']],
	['eu', ['si', 'svn', 'slovenia']],
	['eu', ['es', 'esp', 'spain']],
	['eu', ['se', 'swe', 'sweden']]
];

const regionByCountryKey = new Map<string, ShopRegion>(
	countryRows.flatMap(([region, keys]) => keys.map((key): [string, ShopRegion] => [key, region]))
);

function countryKey(country: string): string {
	return country
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[.,]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

export function regionForCountry(country: string | null | undefined): ShopRegion | null {
	if (!country) return null;
	const key = countryKey(country);
	if (key === '') return null;
	return regionByCountryKey.get(key) ?? 'other';
}
