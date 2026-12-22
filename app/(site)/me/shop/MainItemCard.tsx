import { slickFocusClass } from "../cardFinish";
import Link from "next/link";
import MainPicture from "./MainPicture";
import PixelChain from "./PixelChain";
import type { ShopEntry } from "./ShopBrowser";
import { buyBlocker, CardAction, cardLabel } from "./ShopItemCard";
import { workHours } from "./workHours";

export default function MainItemCard({ item, balance }: { item: ShopEntry; balance: number }) {
  const blocker = buyBlocker({ item, balance });
  const blocked = blocker.visible !== null || blocker.spoken !== null;
  const isPassport = item.category === "passport";

  return (
    <Link
      href={`/me/shop/${item.slug}`}
      data-chained={item.locked || undefined}
      aria-label={cardLabel({ item, blocker })}
      className={`group flex min-w-0 select-none flex-col overflow-hidden rounded-lg bg-bottom bg-repeat-x p-4 font-polysans text-white [image-rendering:pixelated] ${slickFocusClass} ${
        isPassport
          ? "bg-[#20224a] bg-[url(/shop/ditherNavy.svg)]"
          : "bg-[#0d3f3f] bg-[url(/shop/ditherTeal.svg)]"
      }`}
    >
      <span className="relative block h-56 sm:h-64">
        {item.imageUrl ? (
          <MainPicture src={item.imageUrl} selfHosted={item.selfHosted} canCrop={!isPassport} />
        ) : (
          <span className="flex h-full items-center justify-center text-sm text-white/75">
            No picture yet
          </span>
        )}
        {item.locked && <PixelChain />}
      </span>
      <span className="mt-3 break-words font-pixel-hackers text-2xl leading-tight">
        {item.name}
      </span>
      {item.description && (
        <span className="mt-2 line-clamp-2 break-words text-sm leading-snug text-white/85 [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
          {item.description}
        </span>
      )}
      <span aria-hidden="true" className="min-h-4 flex-1" />
      <span
        className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg border-2 px-2 text-center text-sm font-bold ${
          blocked
            ? "border-white/50 bg-black/30"
            : "border-transparent bg-govuk-yellow text-[#0b0c0c]"
        }`}
      >
        <CardAction item={item} unavailable={blocker.visible !== null} />
      </span>
      <span className="mt-2 text-center text-xs text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">
        {item.price === null ? "Needs your address" : workHours(item.price)}
      </span>
    </Link>
  );
}
