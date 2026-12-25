import type { ShopRegion } from './shop-regions';

export interface RegionPriceRow {
	region: string;
	price: number | null;
	hidden: boolean;
}

export type PriceResolution =
	| { status: 'noRegion' }
	| { status: 'hidden' }
	| { status: 'priced'; price: number; region: ShopRegion };

export const noRegionMessage = 'Fetch your address from Hack Club Auth to see prices.';
export const hiddenInRegionMessage = "That item isn't available in your region.";

export function resolveItemPrice(
	basePrice: number,
	regionRows: readonly RegionPriceRow[],
	makerRegion: ShopRegion | null
): PriceResolution {
	if (makerRegion === null) return { status: 'noRegion' };
	const row = regionRows.find((candidate) => candidate.region === makerRegion);
	if (row?.hidden) return { status: 'hidden' };
	return { status: 'priced', price: row?.price ?? basePrice, region: makerRegion };
}

export function purchaseRefusal(
	resolution: PriceResolution
): { code: 'no_region' | 'hidden_in_region'; message: string } | null {
	if (resolution.status === 'noRegion') return { code: 'no_region', message: noRegionMessage };
	if (resolution.status === 'hidden') {
		return { code: 'hidden_in_region', message: hiddenInRegionMessage };
	}
	return null;
}

export function readExpectedPrice(formData: FormData): number | undefined {
  const raw = formData.get("expectedPrice");
  return typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : undefined;
}
