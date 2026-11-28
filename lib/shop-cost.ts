import type { ShopRegion } from './shop-regions';

export const maxCostCents = 1_000_000;
export const zineStampCeilingCents = 50;
export const normalStampRateCents = 45;

export type StampCostCheck = 'unknown' | 'ok' | 'overNormal' | 'overZine';

export interface RegionCostRow {
	region: string;
	costCents?: number | null;
}

export function resolveInternalCost(
	item: { costCents: number | null },
	regionRows: readonly RegionCostRow[],
	region: ShopRegion | null
): number | null {
	const override = region === null ? undefined : regionRows.find((row) => row.region === region);
	return override?.costCents ?? item.costCents ?? null;
}

export function costPerStampCents(costCents: number | null, priceStamps: number): number | null {
	if (costCents === null || priceStamps <= 0) return null;
	return costCents / priceStamps;
}

export function checkStampCost(costCents: number | null, priceStamps: number): StampCostCheck {
	const perStamp = costPerStampCents(costCents, priceStamps);
	if (perStamp === null) return 'unknown';
	if (perStamp > zineStampCeilingCents) return 'overZine';
	if (perStamp > normalStampRateCents) return 'overNormal';
	return 'ok';
}

export function stampCostLabel(check: StampCostCheck): string | null {
	if (check === 'overZine') return 'Over the zine ceiling per stamp';
	if (check === 'overNormal') return 'Over the normal rate per stamp';
	return null;
}

export function worstStampCheck(
	item: { costCents: number | null; price: number },
	regionRows: readonly (RegionCostRow & { price?: number | null })[]
): StampCostCheck {
	const order: StampCostCheck[] = ['unknown', 'ok', 'overNormal', 'overZine'];
	const checks = [
		checkStampCost(item.costCents, item.price),
		...regionRows
			.filter((row) => row.costCents != null)
			.map((row) => checkStampCost(row.costCents ?? null, row.price ?? item.price))
	];
	return checks.reduce((worst, check) => (order.indexOf(check) > order.indexOf(worst) ? check : worst));
}

export function parseCostDollars(value: string): number | null | 'invalid' {
	const cleaned = value.replace(/[$,\s]/g, '');
	if (cleaned === '') return null;
	if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return 'invalid';
	const cents = Math.round(Number(cleaned) * 100);
	return cents > maxCostCents ? 'invalid' : cents;
}

export function centsToDollarsInput(cents: number | null | undefined): string {
	return cents == null ? '' : (cents / 100).toFixed(2);
}

export function isHttpsUrl(value: string): boolean {
	try {
		return new URL(value).protocol === 'https:';
	} catch {
		return false;
	}
}
