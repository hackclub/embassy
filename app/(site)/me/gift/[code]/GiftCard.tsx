"use client";

import Link from "next/link";
import { useActionState } from "react";
import { redeemGiftAction, type RedeemGiftState } from "@/app/actions/shopGift";
import { shopRegionLabels, type ShopRegion } from "@/lib/shop-regions";
import { slickFocusClass, slickPanelClass } from "../../cardFinish";
import HcaDetailsPrompt, { hcaNoAddressText } from "../../HcaDetailsPrompt";
import PendingLabel from "../../PendingLabel";
import DeliveryFields from "../../shop/DeliveryFields";
import type { MakerAddress } from "../../shop/HcaAddress";
import ItemPicture from "../../shop/ItemPicture";
import {
  giftBadCodeText,
  giftButtonClass,
  giftErrorClass,
  giftQuietButtonClass,
  ownGiftText,
} from "../giftStyles";

export type OpenGiftView = {
  itemName: string;
  imageUrl: string | null;
  selfHosted: boolean;
  quantity: number;
  region: ShopRegion | null;
  needsShipping: boolean;
  message: string | null;
  senderName: string;
  isOwn: boolean;
};

export type ReceiverDetails = {
  region: ShopRegion | null;
  address: MakerAddress | null;
  phoneNumber: string | null;
  addAddressHref: string | null;
  changeAddressHref: string;
  returnPath: string;
};

const initialState: RedeemGiftState = {};

// stays mounted when redeeming revalidates the page and the gift turns null
export default function GiftCard({
  code,
  gift,
  receiver,
}: {
  code: string;
  gift: OpenGiftView | null;
  receiver: ReceiverDetails;
}) {
  const [state, action, pending] = useActionState(redeemGiftAction, initialState);

  if (state.redeemed || !gift) {
    return (
      <section className={`${slickPanelClass} mx-auto grid w-full max-w-md gap-4 p-6 text-center`}>
        {state.redeemed ? (
          <div role="status" className="grid gap-4">
            <p className="text-2xl font-medium">{state.redeemed.itemName} is yours!</p>
            <p className="text-sm text-govuk-text-muted">We made an order for you.</p>
            <Link
              href="/me/shop?orders=open"
              className={`${giftButtonClass} inline-flex items-center justify-center`}
            >
              See your orders
            </Link>
          </div>
        ) : (
          <>
            <p>{giftBadCodeText}</p>
            <Link href="/me/gift" className={giftQuietButtonClass}>
              Go to gifts
            </Link>
          </>
        )}
      </section>
    );
  }

  const regionName = gift.region ? shopRegionLabels[gift.region] : null;
  const wrongRegion = receiver.region !== null && receiver.region !== gift.region;
  // DeliveryFields already asks for a missing address or phone on posted items
  const asksInFields = gift.needsShipping && (!receiver.address || !receiver.phoneNumber);

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-4">
      <section className={`${slickPanelClass} grid gap-4 p-5 text-center`}>
        {gift.imageUrl && (
          <div className="relative aspect-[460/215] overflow-hidden rounded-xl bg-black/[0.04] dark:bg-white/[0.04]">
            <ItemPicture
              src={gift.imageUrl}
              alt={gift.itemName}
              sizes="(min-width: 768px) 640px, 100vw"
              selfHosted={gift.selfHosted}
              eager
              paddingClass="p-4"
            />
          </div>
        )}
        <h1 className="break-words text-2xl font-medium leading-tight">
          {gift.senderName} got you a gift
        </h1>
        <p className="break-words text-lg">
          {gift.quantity} × {gift.itemName}
        </p>
        {gift.message && (
          <p className="break-words rounded-xl bg-black/[0.04] p-4 dark:bg-white/[0.06]">
            {gift.message}
          </p>
        )}
        {gift.isOwn && (
          <>
            <p className="text-sm">{ownGiftText}</p>
            <Link href="/me/gift" className={giftQuietButtonClass}>
              Go to your gifts
            </Link>
          </>
        )}
      </section>

      {!gift.isOwn && (
        <form action={action} className="grid gap-4">
          <input type="hidden" name="code" value={code} />

          {wrongRegion && (
            <p role="alert" className={giftErrorClass}>
              This gift is for {regionName}, and your address is somewhere else.{" "}
              <a
                href={receiver.changeAddressHref}
                className={`rounded underline underline-offset-4 ${slickFocusClass}`}
              >
                Change your address
              </a>
            </p>
          )}

          {receiver.region === null && !asksInFields && (
            <HcaDetailsPrompt
              redirectTo={receiver.returnPath}
              insideForm
              addAddressHref={receiver.addAddressHref}
            >
              {receiver.addAddressHref
                ? hcaNoAddressText
                : `This gift is for ${regionName}. Fetch your address from Hack Club Auth so we know you live there.`}
            </HcaDetailsPrompt>
          )}

          <DeliveryFields
            item={{ price: 0, needsShipping: gift.needsShipping, requiresPassport: false }}
            address={receiver.address}
            phoneNumber={receiver.phoneNumber}
            addAddressHref={receiver.addAddressHref}
            returnPath={receiver.returnPath}
          />

          {state.error && (
            <p role="alert" className={giftErrorClass}>
              {state.error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending || wrongRegion}
            aria-busy={pending}
            className={giftButtonClass}
          >
            <PendingLabel pending={pending} label="Redeeming...">
              Redeem gift
            </PendingLabel>
          </button>
        </form>
      )}
    </div>
  );
}
