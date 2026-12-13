import Link from "next/link";
import type { ShopCategory } from "./shopCategories";

const rowClass =
  "flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2 font-polysans text-sm text-govuk-black transition-colors hover:bg-black/[0.04] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:text-white dark:hover:bg-white/[0.06]";
const activeClass = "bg-black/[0.06] font-medium dark:bg-white/[0.08]";

export default function ShopCategoryNav({
  categories,
  activeSlug,
}: {
  categories: ShopCategory[];
  activeSlug: string | null;
}) {
  return (
    <nav
      aria-label="Shop categories"
      className="min-w-0 min-[1440px]:absolute min-[1440px]:inset-y-0 min-[1440px]:right-full min-[1440px]:mr-5 min-[1440px]:w-32 min-[1700px]:mr-8 min-[1700px]:w-40"
    >
      <ul
        role="list"
        className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2 min-[1440px]:sticky min-[1440px]:top-24 min-[1440px]:mx-0 min-[1440px]:flex-col min-[1440px]:gap-1 min-[1440px]:overflow-visible min-[1440px]:px-0 min-[1440px]:pb-0"
      >
        {categories.map((category) => {
          const active = category.slug === activeSlug;
          return (
            <li key={category.slug ?? "all"} className="shrink-0">
              <Link
                href={
                  category.slug
                    ? `/me/shop?category=${encodeURIComponent(category.slug)}`
                    : "/me/shop"
                }
                aria-current={active ? "page" : undefined}
                className={`${rowClass} max-[1439px]:rounded-full max-[1439px]:border max-[1439px]:border-black/10 dark:max-[1439px]:border-white/10 ${active ? activeClass : ""}`}
              >
                <span>{category.label}</span>
                <span className="font-inconsolata text-xs tabular-nums text-govuk-text-muted">
                  {category.count}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
