import Link from "next/link";
import { LockIcon, StampIcon } from "lucide-react";
import ItemPicture from "./ItemPicture";
import PixelChain from "./PixelChain";
import { stamps } from "./stamps";
import { workHours } from "./workHours";
import {
  slickFocusClass,
  slickPanelClass,
  slickSolidClass,
  tagPlainClass,
} from "../cardFinish";

export interface ShopItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number | null;
  stock: number | null;
  maxPerUser: number;
  isPinned: boolean;
  owned: number;
  inStock: boolean;
  locked: boolean;
  requiresPassport: boolean;
  needsShipping: boolean;
  hasActiveOrder: boolean;
}

const bandClass =
  "relative flex w-full shrink-0 items-center justify-center overflow-hidden bg-black/[0.04] dark:bg-white/[0.04]";

export type BuyBlocker = { visible: string | null; spoken: string | null };

export function buyBlocker({
  item,
  balance,
}: {
  item: ShopItem;
  balance: number;
}): BuyBlocker {
  if (item.locked) {
    return { visible: "Locked until we reach the community goal.", spoken: null };
  }
  if (!item.inStock) {
    return { visible: `${item.name} is sold out right now.`, spoken: null };
  }
  if (item.requiresPassport && item.hasActiveOrder) {
    return { visible: "You already have a passport on the way.", spoken: null };
  }
  const perUser =
    item.maxPerUser < 0 ? Infinity : Math.max(0, item.maxPerUser - item.owned);
  if (perUser <= 0) {
    return {
      visible: `You have bought every ${item.name} you can.`,
      spoken: null,
    };
  }
  if (item.price === null) {
    return {
      visible: null,
      spoken: "Fetch your address from Hack Club Auth to see the price.",
    };
  }
  if (balance < item.price) {
    const short = item.price - balance;
    return {
      visible: null,
      spoken: `You need ${short} more ${stamps(short)} to afford this.`,
    };
  }
  return { visible: null, spoken: null };
}

export function CardAction({ item, unavailable }: { item: ShopItem; unavailable: boolean }) {
  if (item.locked) {
    return (
      <>
        <LockIcon aria-hidden="true" className="size-4" /> Locked
      </>
    );
  }
  if (!item.inStock) return "Sold out";
  if (unavailable) return item.hasActiveOrder ? "On the way" : "You have it";
  if (item.price === null) return "See price";
  return (
    <>
      Buy for <StampIcon aria-hidden="true" className="size-4" /> {item.price} {stamps(item.price)}
    </>
  );
}

export function cardLabel({ item, blocker }: { item: ShopItem; blocker: BuyBlocker }) {
  const price =
    item.price === null
      ? "price shown after Hack Club Auth"
      : `${item.price} ${stamps(item.price)}, ${workHours(item.price)}`;
  const spoken = [blocker.visible, blocker.spoken].filter(Boolean).join(" ");
  return `${item.isPinned ? "Pinned: " : ""}${item.name}, ${price}.${spoken ? ` ${spoken}` : ""}`;
}

export default function ShopItemCard({
  item,
  balance,
  selfHosted = false,
  savingGoal = false,
}: {
  item: ShopItem;
  balance: number;
  selfHosted?: boolean;
  savingGoal?: boolean;
}) {
  const blocker = buyBlocker({ item, balance });
  const blocked = blocker.visible !== null || blocker.spoken !== null;

  return (
    <Link
      href={`/me/shop/${item.slug}`}
      data-chained={item.locked || undefined}
      className={`${slickPanelClass} ${slickFocusClass} group flex h-full w-full min-w-0 cursor-pointer select-none flex-col overflow-hidden text-left transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.10)] dark:hover:shadow-[0_8px_24px_rgba(0,0,0,0.5)] motion-reduce:transition-none motion-reduce:hover:translate-y-0`}
      aria-label={`${cardLabel({ item, blocker })}${savingGoal ? " Help save it." : ""}`}
    >
      <span className={`${bandClass} aspect-[460/215] border-b border-black/10 dark:border-white/10`}>
        {item.imageUrl ? (
          <ItemPicture
            src={item.imageUrl}
            alt=""
            sizes="(min-width: 1024px) 290px, (min-width: 768px) 33vw, (min-width: 480px) 50vw, 100vw"
            selfHosted={selfHosted}
            paddingClass="p-2.5"
            className="transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        ) : (
          <span className="px-3 text-center text-sm text-govuk-text-muted">No picture yet</span>
        )}
        {item.locked && <PixelChain />}
        {item.isPinned && (
          <span className={`absolute top-2 left-2 rounded-lg px-2 py-0.5 text-xs font-medium ${slickSolidClass}`}>
            Pinned
          </span>
        )}
        {savingGoal && (
          <span className={`absolute top-2 right-2 rounded-lg px-2 py-0.5 text-xs font-medium ${tagPlainClass}`}>
            Help save it
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col p-3.5">
        <span className="break-words text-base leading-tight font-medium">{item.name}</span>
        {item.description && (
          <span className="mt-1.5 line-clamp-3 break-words text-sm leading-snug text-govuk-text-muted dark:text-white/65">
            {item.description}
          </span>
        )}
        <span aria-hidden="true" className="min-h-3 flex-1" />
        <span
          className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2 text-center text-sm font-medium ${
            blocked
              ? "border-black/15 dark:border-white/20"
              : `border-transparent ${slickSolidClass}`
          }`}
        >
          <CardAction item={item} unavailable={blocker.visible !== null} />
        </span>
        <span className="mt-2 text-center text-xs text-govuk-text-muted dark:text-white/65">
          {item.price === null ? "Needs your address" : workHours(item.price)}
        </span>
      </span>
    </Link>
  );
}
