"use client";

import { StampIcon } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { buyShopItemAction, type ShopFormState } from "@/app/actions/me";
import { buyGiftAction, type BuyGiftState } from "@/app/actions/shopGift";
import type { ShopRegion } from "@/lib/shop-regions";
import { slickFocusClass, slickPanelClass, slickSolidClass } from "../cardFinish";
import GiftCodeResult from "../gift/GiftCodeResult";
import { giftErrorClass } from "../gift/giftStyles";
import PendingLabel from "../PendingLabel";
import DeliveryFields from "./DeliveryFields";
import GiftFields, { BuyModeSwitch } from "./GiftFields";
import type { MakerAddress } from "./HcaAddress";
import QuantityPicker from "./QuantityPicker";
import type { ShopItem } from "./ShopItemCard";
import { stamps } from "./stamps";
import { useOnceKey } from "./useOnceKey";

function OrderResult({ state }: { state: ShopFormState }) {
  if (!state?.error && !state?.ok) return null;
  return (
    <div
      role="alert"
      className={`rounded-xl border p-3 text-sm font-medium ${
        state.error
          ? "border-red-600/40 bg-red-600/10 text-red-800 dark:text-red-300"
          : "border-green-600/40 bg-green-600/10 text-green-800 dark:text-green-300"
      }`}
    >
      {state.error ?? state.ok}
      {state.trackUrl && (
        <Link
          href={state.trackUrl}
          className={`mt-1 flex min-h-11 items-center underline underline-offset-4 ${slickFocusClass}`}
        >
          Track your order
        </Link>
      )}
    </div>
  );
}

export default function BuyItemForm({
  item,
  picture,
  balance,
  address,
  phoneNumber,
  addAddressHref,
  returnPath,
  regionLabel,
  changeAddressHref,
  giftOptions,
  makerRegion,
}: {
  item: ShopItem;
  picture: React.ReactNode;
  balance: number;
  address: MakerAddress | null;
  phoneNumber: string | null;
  addAddressHref: string | null;
  returnPath: string;
  regionLabel: string | null;
  changeAddressHref: string;
  giftOptions: { region: string; price: number | null }[] | null;
  makerRegion: ShopRegion | null;
}) {
  const [state, action, pending] = useActionState<ShopFormState, FormData>(
    buyShopItemAction,
    undefined,
  );
  const [giftState, giftAction, giftPending] = useActionState<BuyGiftState, FormData>(
    buyGiftAction,
    {},
  );
  const [quantityText, setQuantityText] = useState("1");
  const [asGift, setAsGift] = useState(false);
  const [region, setRegion] = useState<string>(makerRegion ?? "");
  const [dismissedCode, setDismissedCode] = useState<string | null>(null);

  // the whole objects, so two identical answers both count
  const stampOnceKey = useOnceKey(state?.ok ? state : null, giftState.gift ?? null);

  const gifting = asGift && giftOptions !== null;
  const newGift = giftState.gift?.code === dismissedCode ? undefined : giftState.gift;
  const busy = pending || giftPending;
  const price = gifting
    ? (giftOptions.find((option) => option.region === region)?.price ?? null)
    : item.price;

  const perUser =
    item.maxPerUser < 0 ? Infinity : Math.max(0, item.maxPerUser - item.owned);
  const stockLeft = item.stock === null || item.stock < 0 ? Infinity : item.stock;
  // a gift counts against the friend's limit, not what you already own
  const giftLimit = item.maxPerUser < 0 ? Infinity : item.maxPerUser;
  const maxQuantity = item.requiresPassport
    ? 1
    : Math.min(stockLeft, gifting ? giftLimit : perUser);
  const quantity = Math.max(
    1,
    Math.min(Math.floor(Number(quantityText)) || 1, maxQuantity),
  );
  const total = (price ?? 0) * quantity;
  const shortfall = Math.max(0, total - balance);

  const shortText = shortfall > 0 ? `You need ${shortfall} more ${stamps(shortfall)}` : null;
  const ownRefusal = item.hasActiveOrder
    ? "Your passport is on the way"
    : perUser <= 0
      ? "You already have the most you can get"
      : price === null
        ? "Add your address to see the price"
        : shortText;
  const giftRefusal = !region
    ? "Pick where your friend lives"
    : price === null
      ? "Not available there"
      : maxQuantity <= 0
        ? "You can't gift this one"
        : shortText;
  const refusal = item.locked
    ? "Locked until we reach the goal"
    : !item.inStock
      ? "Sold out"
      : gifting
        ? giftRefusal
        : ownRefusal;
  const buyLabel = gifting ? "Buy as a gift for" : "Buy for";

  return (
    <form
      action={gifting ? giftAction : action}
      onSubmit={stampOnceKey}
      className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:grid-rows-[auto_1fr]"
    >
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="onceKey" defaultValue="" />
      <input type="hidden" name="quantity" value={quantity} />
      {price !== null && <input type="hidden" name="expectedPrice" value={price} />}

      <div className="min-w-0 lg:col-span-2">{picture}</div>

      <div className="min-w-0 lg:row-span-2">
        <div className={`${slickPanelClass} grid gap-4 p-5 lg:sticky lg:top-4`}>
          {giftOptions && !newGift && !item.locked && <BuyModeSwitch asGift={asGift} onChange={setAsGift} />}

          <div>
            {price !== null && (
              <p className="flex items-center gap-2 text-3xl font-medium tabular-nums">
                <StampIcon aria-hidden="true" className="size-7" />
                {price} {stamps(price)}
              </p>
            )}
            <p className="mt-1.5 text-sm text-govuk-text-muted dark:text-white/65">
              you have {balance} {stamps(balance)}
              {regionLabel && !gifting && (
                <>
                  <br />
                  prices for {regionLabel} ·{" "}
                  <a
                    href={changeAddressHref}
                    className={`rounded font-medium text-govuk-black underline underline-offset-4 dark:text-white ${slickFocusClass}`}
                  >
                    change
                  </a>
                </>
              )}
            </p>
          </div>

          {item.description && (
            <p className="break-words leading-relaxed">{item.description}</p>
          )}

          {newGift ? (
            <GiftCodeResult
              code={newGift.code}
              quantity={newGift.quantity}
              itemName={item.name}
              onAnother={() => setDismissedCode(newGift.code)}
            />
          ) : (
            <>
              {!item.requiresPassport && !item.locked && maxQuantity > 0 && (
                <QuantityPicker
                  text={quantityText}
                  quantity={quantity}
                  maxQuantity={maxQuantity}
                  onTextChange={setQuantityText}
                />
              )}

              {gifting ? (
                <>
                  <GiftFields region={region} onRegionChange={setRegion} />
                  {giftState.error && (
                    <p role="alert" className={giftErrorClass}>
                      {giftState.error}
                    </p>
                  )}
                </>
              ) : (
                <OrderResult state={state} />
              )}

              <button
                type="submit"
                disabled={busy || refusal !== null}
                aria-busy={busy}
                className={`min-h-12 w-full rounded-xl border px-4 text-base font-medium ${slickFocusClass} ${
                  refusal === null
                    ? `cursor-pointer border-transparent hover:opacity-85 disabled:opacity-60 ${slickSolidClass}`
                    : "border-black/15 text-govuk-text-muted dark:border-white/20 dark:text-white/65"
                }`}
              >
                <PendingLabel pending={busy} label="Ordering...">
                  {refusal ?? `${buyLabel} ${total} ${stamps(total)}`}
                </PendingLabel>
              </button>
              {item.locked && (
                <Link
                  href="/me/projects"
                  className={`flex min-h-12 items-center justify-center rounded-xl px-4 text-base font-medium hover:opacity-85 ${slickSolidClass} ${slickFocusClass}`}
                >
                  Help save it
                </Link>
              )}
            </>
          )}
        </div>
      </div>

      {!gifting && !item.locked && (
        <div className="min-w-0 lg:col-span-2">
          <DeliveryFields
            item={item}
            address={address}
            phoneNumber={phoneNumber}
            addAddressHref={addAddressHref}
            returnPath={returnPath}
          />
        </div>
      )}
    </form>
  );
}
