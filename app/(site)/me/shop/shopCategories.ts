const categoryLabels: Record<string, string> = {
  id: "ID cards",
  swag: "Swag",
  passport: "Passport",
  accessory: "Accessories",
  tech: "Tech",
};

export type ShopCategory = {
  slug: string | null;
  label: string;
  count: number;
};

export function categoryLabel(slug: string): string {
  return categoryLabels[slug] ?? slug.charAt(0).toUpperCase() + slug.slice(1);
}

export function buildShopCategories(
  itemCategories: (string | null)[],
): ShopCategory[] {
  const counts = new Map<string, number>();
  for (const category of itemCategories) {
    if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const named = [...counts.entries()]
    .map(([slug, count]) => ({ slug, label: categoryLabel(slug), count }))
    .sort((first, second) => first.label.localeCompare(second.label));
  return [{ slug: null, label: "All", count: itemCategories.length }, ...named];
}
