import Link from "next/link";
import { slickFocusClass } from "../cardFinish";
import type { ExploreSort } from "./exploreData";

function exploreHref(following: boolean, sort: ExploreSort) {
  const params = new URLSearchParams();
  if (following) params.set("filter", "following");
  if (sort === "top") params.set("sort", sort);
  const query = params.toString();
  return query ? `/me/explore?${query}` : "/me/explore";
}

function Tabs({
  label,
  options,
}: {
  label: string;
  options: { label: string; href: string; active: boolean }[];
}) {
  return (
    <nav aria-label={label} className="flex gap-4">
      {options.map((option) => (
        <Link
          key={option.href}
          href={option.href}
          prefetch={false}
          aria-current={option.active ? "page" : undefined}
          className={`underline-offset-4 ${option.active ? "font-bold underline" : "text-govuk-text-muted hover:underline"} ${slickFocusClass}`}
        >
          {option.label}
        </Link>
      ))}
    </nav>
  );
}

export default function ExploreFilter({
  following,
  sort,
}: {
  following: boolean;
  sort: ExploreSort;
}) {
  return (
    <div className="mb-4 flex flex-wrap justify-between gap-x-8 gap-y-2 text-sm">
      <Tabs
        label="Filter projects"
        options={[
          { label: "everyone", href: exploreHref(false, sort), active: !following },
          { label: "following", href: exploreHref(true, sort), active: following },
        ]}
      />
      <Tabs
        label="Sort projects"
        options={[
          { label: "newest", href: exploreHref(following, "newest"), active: sort === "newest" },
          { label: "most upvoted", href: exploreHref(following, "top"), active: sort === "top" },
        ]}
      />
    </div>
  );
}
