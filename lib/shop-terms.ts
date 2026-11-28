// bump when the terms change so everyone accepts the new ones
export const shopTermsVersion = 1;

export const shopTerms = [
  "Fulfillment can take anywhere from 1 day to 2 weeks.",
  "If we can't find your item within budget, we'll send you an HCB grant to buy it yourself instead.",
  "We may send a cheaper version of an item, as long as it's what was promised.",
  "Item prices can change at any time without notice.",
  "We'll give at least 3 days' notice before an item is removed from the shop.",
] as const;

export function hasAcceptedShopTerms(acceptedVersion: number | null | undefined): boolean {
  return acceptedVersion != null && acceptedVersion >= shopTermsVersion;
}
