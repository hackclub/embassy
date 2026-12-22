import Link from "next/link";
import { slickFocusClass } from "../cardFinish";

export default function ExploreFilter({ following }: { following: boolean }) {
  const options = [
    { label: "everyone", href: "/me/explore", active: !following },
    { label: "following", href: "/me/explore?filter=following", active: following },
  ];
  return (
    <nav aria-label="Filter projects" className="mb-4 flex gap-4 text-sm">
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
