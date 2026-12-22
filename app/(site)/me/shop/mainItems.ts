import type { ShopEntry } from "./ShopBrowser";

export function pickMainItems(entries: ShopEntry[]): ShopEntry[] {
  return entries
    .filter((entry) => entry.isPinned)
    .sort(
      (first, second) =>
        Number(second.category === "passport") - Number(first.category === "passport"),
    )
    .slice(0, 2);
}
