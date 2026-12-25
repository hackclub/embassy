import IntentLink from "@/app/components/IntentLink";
import { ClockIcon, slickPanelClass } from "./cardFinish";

export const projectTileGridClass =
  "grid min-w-0 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]";

const titleLinkClass =
  "after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:outline-offset-2 focus-visible:after:outline-govuk-blue";

export default function ProjectTile({
  title,
  href,
  external = false,
  thumbnailUrl,
  description,
  hours,
  tag,
  footer,
  className = "",
  ...rest
}: {
  title: string;
  href: string | null;
  external?: boolean;
  thumbnailUrl: string | null;
  description: string | null;
  hours?: React.ReactNode;
  tag?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
} & Omit<React.ComponentProps<"article">, "title">) {
  return (
    <article
      {...rest}
      className={`${slickPanelClass} group/tile relative flex flex-col rounded-md! transition-[border-color,box-shadow,transform] duration-200 ${
        href
          ? "hover:-translate-y-0.5 hover:border-black/30 hover:shadow-[0_8px_24px_rgba(0,0,0,0.12)] motion-reduce:hover:translate-y-0 dark:hover:border-white/35"
          : ""
      } ${className}`}
    >
      <div className="relative m-1.5 mb-0 aspect-[16/10] overflow-hidden rounded-sm bg-black/[0.05] dark:bg-white/[0.06]">
        {thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumbnailUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-transform duration-300 group-hover/tile:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover/tile:scale-100"
          />
        ) : (
          <span
            aria-hidden="true"
            className="noselect flex size-full items-center justify-center font-pixel-hackers text-6xl text-black/20 dark:text-white/25"
          >
            {Array.from(title.trim())[0]?.toUpperCase() ?? "?"}
          </span>
        )}
        {tag && <div className="pointer-events-none absolute top-1.5 left-1.5">{tag}</div>}
      </div>

      <div className="flex flex-1 flex-col px-3 pt-2.5 pb-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="min-w-0 truncate text-[0.9375rem] leading-tight font-medium">
            {!href ? (
              title
            ) : external ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className={titleLinkClass}>
                {title}
              </a>
            ) : (
              <IntentLink href={href} className={titleLinkClass}>
                {title}
              </IntentLink>
            )}
          </h2>
          {hours && (
            <span className="relative z-10 flex shrink-0 items-center gap-1 font-inconsolata text-xs text-govuk-text-muted tabular-nums dark:text-white/65">
              <ClockIcon />
              {hours}
            </span>
          )}
        </div>
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed break-words text-govuk-text-muted dark:text-white/65">
          {description || "No description yet."}
        </p>
        {footer && (
          <div className="mt-auto flex items-center justify-between gap-3 pt-3 text-xs">
            {footer}
          </div>
        )}
      </div>
    </article>
  );
}
