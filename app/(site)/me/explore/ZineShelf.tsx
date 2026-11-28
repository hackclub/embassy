import Eyebrow from "../Eyebrow";
import type { ExploreZine } from "./zineData";

const coverClass =
  "block aspect-[3/4] overflow-hidden rounded-xl border border-black/10 bg-black/[0.04] shadow-[0_1px_4px_rgba(0,0,0,0.08)] transition-[transform,box-shadow] duration-200 group-hover:-translate-y-1 group-hover:shadow-[0_10px_24px_rgba(0,0,0,0.18)] motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 dark:border-white/10 dark:bg-white/[0.04]";

function ZineCover({ zine }: { zine: ExploreZine }) {
  const cover = (
    <span className={coverClass}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={zine.zineUrl}
        alt={`${zine.title} zine cover`}
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover"
      />
    </span>
  );
  const caption = (
    <span className="mt-2 block">
      <span className="block truncate text-sm font-medium leading-tight">
        {zine.title}
      </span>
      <span className="block truncate text-xs text-govuk-text-muted">
        by @{zine.author}
      </span>
    </span>
  );
  return zine.href ? (
    <a
      href={zine.href}
      target="_blank"
      rel="noopener noreferrer"
      className="group block w-44 shrink-0 snap-start rounded-xl focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue sm:w-52"
    >
      {cover}
      {caption}
    </a>
  ) : (
    <div className="group block w-44 shrink-0 snap-start sm:w-52">
      {cover}
      {caption}
    </div>
  );
}

export default function ZineShelf({ zines }: { zines: ExploreZine[] }) {
  if (zines.length === 0) return null;
  return (
    <section className="mb-10 min-w-0">
      <Eyebrow>zines</Eyebrow>
      <div className="-mx-1 flex max-w-full snap-x snap-mandatory scroll-px-1 gap-5 overflow-x-auto overscroll-x-contain px-1 pt-2 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {zines.map((zine) => (
          <ZineCover key={zine.id} zine={zine} />
        ))}
      </div>
    </section>
  );
}
