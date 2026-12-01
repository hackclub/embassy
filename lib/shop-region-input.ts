import { z } from 'zod';
import { maxCostCents, parseCostDollars } from './shop-cost';
import { isShopRegion, shopRegions, type ShopRegion } from './shop-regions';

export const regionalPriceSchema = z.object({
	region: z.enum(shopRegions),
	price: z.int().min(1, 'Regional price must be at least 1').nullable(),
	hidden: z.boolean().default(false),
	costCents: z
		.int()
		.min(0, "Regional cost can't be negative")
		.max(maxCostCents, 'Regional cost is unreasonably large')
		.nullable()
		.optional()
});

export const regionalPriceListSchema = z
	.array(regionalPriceSchema)
	.max(shopRegions.length)
	.refine((rows) => new Set(rows.map((row) => row.region)).size === rows.length, {
		message: 'Each region can only appear once'
	});

// blank rows that are not hidden carry no override, so they are dropped
export function dropBlankRegionRows<
	Row extends { price: number | null; hidden: boolean; costCents?: number | null }
>(rows: readonly Row[]): Row[] {
	return rows.filter((row) => row.price !== null || row.hidden || (row.costCents ?? null) !== null);
}

export const regionalPricesSchema = regionalPriceListSchema.transform(dropBlankRegionRows);

export type RegionalPriceInput = z.input<typeof regionalPriceSchema>;

export function regionPriceFieldName(region: ShopRegion): string {
	return `regionPrice_${region}`;
}

export function regionHiddenFieldName(region: ShopRegion): string {
	return `regionHidden_${region}`;
}

export function regionCostFieldName(region: ShopRegion): string {
	return `regionCost_${region}`;
}

export function regionalPricesFromForm(formData: FormData): RegionalPriceInput[] {
	return shopRegions.map((region) => {
		const rawPrice = formData.get(regionPriceFieldName(region));
		const trimmed = typeof rawPrice === 'string' ? rawPrice.trim() : '';
		const parsed = trimmed === '' ? null : Number(trimmed);
		const rawCost = formData.get(regionCostFieldName(region));
		const parsedCost = typeof rawCost === 'string' ? parseCostDollars(rawCost) : undefined;
		return {
			region,
			// a non-number stays NaN so the schema rejects it instead of silently using the base price
			price: parsed,
			hidden: formData.get(regionHiddenFieldName(region)) === 'on',
			...(parsedCost === undefined ? {} : { costCents: parsedCost === 'invalid' ? Number.NaN : parsedCost })
		};
	});
}

export function regionalPriceFormError(formData: FormData): string | undefined {
	for (const row of regionalPricesFromForm(formData)) {
		if (row.costCents !== undefined && row.costCents !== null && Number.isNaN(row.costCents)) {
			return 'Regional costs must be dollar amounts like 4.50.';
		}
		if (row.price === null) continue;
		if (!Number.isInteger(row.price)) return 'Regional prices must be whole numbers.';
		if (row.price < 1) return 'Regional prices must be at least 1.';
	}
	return undefined;
}

export function toRegionRows(
	rows: readonly { region: string; price: number | null; hidden: boolean; costCents?: number | null }[]
): { region: ShopRegion; price: number | null; hidden: boolean; costCents?: number | null }[] {
	return rows.flatMap((row) => (isShopRegion(row.region) ? [{ ...row, region: row.region }] : []));
}
