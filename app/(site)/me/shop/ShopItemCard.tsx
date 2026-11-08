"use client";

import Image from "next/image";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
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

export interface ShopItem {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
  stock: number | null;
  maxPerUser: number;
  isPinned: boolean;
  owned: number;
  inStock: boolean;
  requiresPassport: boolean;
  hasActiveOrder: boolean;
}

const STICKER_FILTER =
  "grayscale(1) " +
  "drop-shadow(0_0_2px_rgb(255_255_255)) " +
  "drop-shadow(0_0_8px_rgba(255,255,255,0.9))";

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
  const frame = `flex aspect-square w-full items-center justify-center${
    dim ? " opacity-55" : ""
  }`;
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
        className={`size-full select-none object-contain [filter:${STICKER_FILTER}]`}
      />
    </div>
  );
}

export function PriceBadge({ price }: { price: number }) {
  return (
    <Badge
      variant="default"
      className="rounded-none border-0 bg-govuk-black px-2 py-0.5 text-[11px] font-bold tracking-widest text-govuk-white uppercase"
    >
      {price} {stamps(price)}
    </Badge>
  );
}

export function ItemBadges({ item }: { item: ShopItem }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      {!item.inStock && (
        <Badge variant="outline" className="border-govuk-red text-govuk-red">
          Sold out
        </Badge>
      )}
      {item.inStock && (
        <Badge
          variant="outline"
          className="border-govuk-green bg-govuk-green text-govuk-white"
        >
          In stock
        </Badge>
      )}
      {item.owned > 0 && (
        <Badge variant="outline" className="border-govuk-grey-4 text-govuk-grey-4">
          You own {item.owned}
        </Badge>
      )}
      {item.requiresPassport && item.hasActiveOrder && (
        <Badge variant="outline" className="border-govuk-grey-4 text-govuk-grey-4">
          Passport on the way
        </Badge>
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
    return { visible: `You have bought every ${item.name} you can.`, spoken: null };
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
  selfHosted = false,
}: {
  item: ShopItem;
  balance: number;
  address: MakerAddress | null;
  selfHosted?: boolean;
}) {
  const blocker = buyBlocker({ item, balance });
  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-xl font-bold text-govuk-black">
          {item.name}
        </DialogTitle>
      </DialogHeader>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col items-center gap-3">
          <StickerImage
            name={item.name}
            imageUrl={item.imageUrl}
            dim={blocker.visible !== null || blocker.spoken !== null}
            selfHosted={selfHosted}
          />
          <PriceBadge price={item.price} />
          <ItemBadges item={item} />
          {item.description && (
            <p className="max-w-sm text-center text-base leading-relaxed text-govuk-black">
              {item.description}
            </p>
          )}
        </div>
        <div className="flex flex-col">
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
            hasActiveOrder={item.hasActiveOrder}
            address={address}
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
  selfHosted = false,
}: {
  item: ShopItem;
  balance: number;
  address: MakerAddress | null;
  selfHosted?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const blocker = buyBlocker({ item, balance });
  const blocked = blocker.visible !== null || blocker.spoken !== null;
  const spoken = [blocker.visible, blocker.spoken].filter(Boolean).join(" ");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        className="flex w-full cursor-pointer select-none flex-col items-center gap-3 bg-transparent text-center focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-govuk-focus focus-visible:shadow-none"
        aria-label={`${item.isPinned ? "Pinned: " : ""}${item.name}, ${item.price} ${stamps(
          item.price,
        )}.${spoken ? ` ${spoken}` : ""}`}
      >
        <StickerImage name={item.name} imageUrl={item.imageUrl} dim={blocked} selfHosted={selfHosted} />
        <span className="text-base leading-snug font-bold text-govuk-black">
          {item.name}
        </span>
        <span className="flex items-center gap-2">
          <PriceBadge price={item.price} />
          {item.isPinned && (
            <Badge
              variant="outline"
              className="rounded-none border-govuk-blue px-2 py-0.5 text-[11px] font-bold tracking-widest text-govuk-blue uppercase"
            >
              Pinned
            </Badge>
          )}
        </span>
        <span className="flex min-h-9 items-start justify-center text-sm text-govuk-text-muted">
          {blocker.visible ?? ""}
        </span>
      </DialogTrigger>

      <DialogContent className="sm:max-w-2xl">
        <ShopItemDialogBody
          item={item}
          balance={balance}
          address={address}
          selfHosted={selfHosted}
        />
      </DialogContent>
    </Dialog>
  );
}