export type ShopSort = "cheapest" | "priciest" | "newest";

export const shopSorts: { value: ShopSort; label: string }[] = [
  { value: "cheapest", label: "Cheapest" },
  { value: "priciest", label: "Priciest" },
  { value: "newest", label: "Newest" },
];

export function isShopSort(value: string | null): value is ShopSort {
  return shopSorts.some((sort) => sort.value === value);
}

type Sortable = { price: number | null; isPinned: boolean; addedAt: number };

export function sortShopItems<Item extends Sortable>(items: Item[], sort: ShopSort): Item[] {
  return [...items].sort((first, second) => {
    if (first.isPinned !== second.isPinned) return first.isPinned ? -1 : 1;
    if (sort === "newest" || first.price === second.price) return second.addedAt - first.addedAt;
    if (first.price === null) return 1;
    if (second.price === null) return -1;
    return sort === "cheapest" ? first.price - second.price : second.price - first.price;
  });
}
