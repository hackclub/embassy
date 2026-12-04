"use client";

import Image from "next/image";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import BuyItemForm, { type MakerAddress } from "./BuyItemForm";
import { stamps } from "./stamps";
import { slickPanelClass, slickPillClass } from "../cardFinish";

export interface ShopItem {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number | null;
  stock: number | null;
  maxPerUser: number;
  isPinned: boolean;
  owned: number;
  inStock: boolean;
  requiresPassport: boolean;
  needsShipping: boolean;
  hasActiveOrder: boolean;
}

const bandClass =
  "relative flex h-52 w-full shrink-0 items-center justify-center overflow-hidden bg-black/[0.04] dark:bg-white/[0.04]";

function StickerImage({
  name,
  imageUrl,
  dim,
  selfHosted = false,
}: {
  name: string;
  imageUrl: string | null;
  dim: boolean;
  selfHosted?: boolean;
}) {
  const frame = `${bandClass} rounded-xl${dim ? " opacity-55" : ""}`;
  if (!imageUrl) {
    return (
      <div className={frame}>
        <span className="px-3 text-center text-sm text-govuk-text-muted">
          No picture yet
        </span>
      </div>
    );
  }
  return (
    <div className={frame}>
      <Image
        src={imageUrl}
        alt={name}
        width={600}
        height={600}
        draggable={false}
        unoptimized={selfHosted}
        className="absolute inset-0 size-full select-none object-contain p-4"
      />
    </div>
  );
}

export function PriceBadge({ price }: { price: number | null }) {
  if (price === null) {
    return <span className={slickPillClass}>Price after Hack Club Auth</span>;
  }
  return (
    <span className={slickPillClass}>
      {price} {stamps(price)}
    </span>
  );
}

const stockPillClass = {
  inStock:
    "bg-green-600/10 text-green-800 dark:bg-green-400/10 dark:text-green-300",
  soldOut: "bg-red-600/10 text-red-800 dark:bg-red-400/10 dark:text-red-300",
};

export function ItemBadges({ item }: { item: ShopItem }) {
  return (
    <div className="contents">
      {!item.inStock && (
        <span className={`${slickPillClass} ${stockPillClass.soldOut}`}>
          Sold out
        </span>
      )}
      {item.inStock && (
        <span className={`${slickPillClass} ${stockPillClass.inStock}`}>
          In stock
        </span>
      )}
      {item.owned > 0 && (
        <span className={slickPillClass}>You own {item.owned}</span>
      )}
      {item.requiresPassport && item.hasActiveOrder && (
        <span className={slickPillClass}>Passport on the way</span>
      )}
    </div>
  );
}

export type BuyBlocker = { visible: string | null; spoken: string | null };

export function buyBlocker({
  item,
  balance,
}: {
  item: ShopItem;
  balance: number;
}): BuyBlocker {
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

export function ShopItemDialogBody({
  item,
  balance,
  address,
  phoneNumber,
  addAddressHref = null,
  selfHosted = false,
}: {
  item: ShopItem;
  balance: number;
  address: MakerAddress | null;
  phoneNumber: string | null;
  addAddressHref?: string | null;
  selfHosted?: boolean;
}) {
  const blocker = buyBlocker({ item, balance });
  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-words font-polysans text-xl font-medium text-govuk-black dark:text-white">
          {item.name}
        </DialogTitle>
      </DialogHeader>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="flex w-full min-w-0 flex-col gap-3">
          <StickerImage
            name={item.name}
            imageUrl={item.imageUrl}
            dim={blocker.visible !== null || blocker.spoken !== null}
            selfHosted={selfHosted}
          />
          {item.description && (
            <p className="break-words text-sm leading-relaxed text-govuk-black dark:text-white/80">
              {item.description}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <PriceBadge price={item.price} />
            <ItemBadges item={item} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col">
          <BuyItemForm
            itemId={item.id}
            itemName={item.name}
            price={item.price}
            balance={balance}
            maxPerUser={item.maxPerUser}
            stock={item.stock}
            owned={item.owned}
            inStock={item.inStock}
            requiresPassport={item.requiresPassport}
            needsShipping={item.needsShipping}
            hasActiveOrder={item.hasActiveOrder}
            address={address}
            phoneNumber={phoneNumber}
            addAddressHref={addAddressHref}
          />
        </div>
      </div>
    </>
  );
}

export default function ShopItemCard({
  item,
  balance,
  address,
  phoneNumber,
  addAddressHref = null,
  selfHosted = false,
}: {
  item: ShopItem;
  balance: number;
  address: MakerAddress | null;
  phoneNumber: string | null;
  addAddressHref?: string | null;
  selfHosted?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const blocker = buyBlocker({ item, balance });
  const blocked = blocker.visible !== null || blocker.spoken !== null;
  const spoken = [blocker.visible, blocker.spoken].filter(Boolean).join(" ");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        className={`${slickPanelClass} group flex h-full w-full min-w-0 cursor-pointer select-none flex-col overflow-hidden text-left transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.10)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:hover:shadow-[0_8px_24px_rgba(0,0,0,0.5)]`}
        aria-label={`${item.isPinned ? "Pinned: " : ""}${item.name}, ${
          item.price === null
            ? "price shown after Hack Club Auth"
            : `${item.price} ${stamps(item.price)}`
        }.${spoken ? ` ${spoken}` : ""}`}
      >
        <span
          className={`${bandClass} border-b border-black/10 dark:border-white/10${blocked ? " opacity-55" : ""}`}
        >
          {item.imageUrl ? (
            <Image
              src={item.imageUrl}
              alt=""
              width={600}
              height={450}
              sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
              decoding="async"
              draggable={false}
              unoptimized={selfHosted}
              className="absolute inset-0 size-full select-none object-contain p-4 transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            />
          ) : (
            <span className="px-3 text-center text-sm text-govuk-text-muted">
              No picture yet
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-2 px-3.5 py-3">
          <span className="break-words font-polysans text-base font-medium leading-tight">
            {item.name}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <PriceBadge price={item.price} />
            {item.isPinned && <span className={slickPillClass}>Pinned</span>}
          </span>
          {blocker.visible && (
            <span className="break-words text-xs text-govuk-text-muted">
              {blocker.visible}
            </span>
          )}
        </span>
      </DialogTrigger>

      <DialogContent className="rounded-2xl border border-black/10 bg-white p-6 font-polysans text-govuk-black ring-0 dark:border-white/10 dark:bg-[#1c1c1f] dark:text-white sm:max-w-2xl">
        <ShopItemDialogBody
          item={item}
          balance={balance}
          address={address}
          phoneNumber={phoneNumber}
          addAddressHref={addAddressHref}
          selfHosted={selfHosted}
        />
      </DialogContent>
    </Dialog>
  );
}
