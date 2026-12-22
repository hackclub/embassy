"use client";

import { ChevronDownIcon } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { slickFocusClass, slickSolidClass } from "../cardFinish";
import ShopGrid from "./ShopGrid";
import { pickMainItems } from "./mainItems";
import ShopItemCard, { buyBlocker, type ShopItem } from "./ShopItemCard";
import { buildShopCategories } from "./shopCategories";
import { isShopSort, shopSorts, sortShopItems } from "./shopFilters";

export type ShopEntry = ShopItem & {
  category: string | null;
  selfHosted: boolean;
  addedAt: number;
};

function FilterGroup({
  label,
  options,
  active,
  onPick,
}: {
  label: string;
  options: { value: string | null; label: string }[];
  active: string | null;
  onPick: (value: string | null) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span aria-hidden="true" className="mr-2 text-govuk-text-muted">
        {label}
      </span>
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={option.value === active}
          onClick={() => onPick(option.value)}
          className={`min-h-9 cursor-pointer rounded-full border px-3.5 pointer-coarse:min-h-11 ${slickFocusClass} ${
            option.value === active
              ? `border-transparent ${slickSolidClass}`
              : "border-black/15 bg-white/90 hover:bg-black/[0.04] dark:border-white/20 dark:bg-[#1c1c1f]/90 dark:hover:bg-white/10"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export default function ShopBrowser({
  entries,
  balance,
  goalItemId,
}: {
  entries: ShopEntry[];
  balance: number;
  goalItemId: string | null;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const categories = buildShopCategories(entries.map((entry) => entry.category));
  const wantedCategory = searchParams.get("category");
  const category = categories.some((entry) => entry.slug === wantedCategory)
    ? wantedCategory
    : null;
  const show = searchParams.get("show") === "affordable" ? "affordable" : null;
  const wantedSort = searchParams.get("sort");
  const sort = isShopSort(wantedSort) ? wantedSort : "cheapest";

  function setFilter(key: string, value: string | null) {
    const next = new URLSearchParams(searchParams);
    if (value === null) next.delete(key);
    else next.set(key, value);
    window.history.replaceState(null, "", next.size > 0 ? `${pathname}?${next}` : pathname);
  }

  const shownAbove = category || show ? [] : pickMainItems(entries);
  const visible = sortShopItems(
    entries.filter((entry) => {
      if (shownAbove.includes(entry)) return false;
      if (category && entry.category !== category) return false;
      if (!show) return true;
      const blocker = buyBlocker({ item: entry, balance });
      return blocker.visible === null && blocker.spoken === null;
    }),
    sort,
  );

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 font-polysans text-sm text-govuk-black dark:text-white">
        <FilterGroup
          label="Show"
          options={[
            { value: null, label: "All" },
            { value: "affordable", label: "I can afford" },
          ]}
          active={show}
          onPick={(value) => setFilter("show", value)}
        />
        <FilterGroup
          label="Category"
          options={categories.map((entry) => ({ value: entry.slug, label: entry.label }))}
          active={category}
          onPick={(value) => setFilter("category", value)}
        />
        <label className="flex items-center gap-3 sm:ml-auto">
          <span className="text-govuk-text-muted">Sort</span>
          <span className="relative">
            <select
              value={sort}
              onChange={(event) => setFilter("sort", event.target.value)}
              className={`min-h-9 cursor-pointer appearance-none rounded-lg border border-black/15 bg-white py-1 pr-9 pl-3 pointer-coarse:min-h-11 dark:border-white/20 dark:bg-[#1c1c1f] ${slickFocusClass}`}
            >
              {shopSorts.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDownIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2"
            />
          </span>
        </label>
      </div>

      {visible.length === 0 && shownAbove.length > 0 ? null : visible.length === 0 ? (
        <p className="py-16 text-center font-polysans text-govuk-text-muted">
          {show
            ? "Nothing you can afford here yet. Ship a project to earn more stamps."
            : "Nothing in this category yet."}
        </p>
      ) : (
        <ShopGrid key={`${category}-${show}-${sort}`}>
          {visible.map((entry) => (
            <ShopItemCard
              key={entry.id}
              item={entry}
              balance={balance}
              savingGoal={entry.id === goalItemId}
              selfHosted={entry.selfHosted}
            />
          ))}
        </ShopGrid>
      )}
    </>
  );
}
