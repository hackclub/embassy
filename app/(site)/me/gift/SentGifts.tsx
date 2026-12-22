import { isSelfHostedImageUrl } from "@/lib/r2-public-url";
import type { SentGift } from "@/lib/services/shopGift.service";
import { isShopRegion, shopRegionLabels } from "@/lib/shop-regions";
import { slickPanelClass } from "../cardFinish";
import ItemPicture from "../shop/ItemPicture";
import CancelGiftButton from "./CancelGiftButton";
import CopyButton from "./CopyButton";
import { giftQuietButtonClass } from "./giftStyles";

const stateLabels: Record<SentGift["state"], string> = {
  waiting: "Waiting",
  redeemed: "Redeemed",
  canceled: "Canceled",
};

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export default function SentGifts({ gifts }: { gifts: SentGift[] }) {
  return (
    <section className={`${slickPanelClass} p-5`}>
      <h2 className="text-xl leading-tight font-medium">Gifts you sent</h2>
      {gifts.length === 0 ? (
        <p className="mt-3 text-govuk-text-muted dark:text-white/65">
          Nothing yet. Pick something in the shop and choose &quot;As a gift&quot;.
        </p>
      ) : (
        <ul role="list" className="mt-2 divide-y divide-black/10 dark:divide-white/10">
          {gifts.map((gift) => (
            <li key={gift.id} className="grid gap-3 py-4 last:pb-0">
              <div className="flex items-start gap-3">
                <div className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-black/[0.04] dark:bg-white/[0.04]">
                  {gift.imageUrl && (
                    <ItemPicture
                      src={gift.imageUrl}
                      alt=""
                      sizes="64px"
                      selfHosted={isSelfHostedImageUrl(gift.imageUrl)}
                      paddingClass="p-1"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="break-words font-medium leading-tight">
                    {gift.quantity} × {gift.itemName}
                  </p>
                  <p className="mt-1 text-sm text-govuk-text-muted dark:text-white/65">
                    {dateFormat.format(gift.createdAt)} · {stateLabels[gift.state]}
                    {isShopRegion(gift.region) && ` · for ${shopRegionLabels[gift.region]}`}
                  </p>
                </div>
              </div>
              {gift.message && <p className="break-words text-sm">{gift.message}</p>}
              {gift.state === "waiting" && (
                <div className="flex flex-wrap gap-2">
                  {gift.code && (
                    <CopyButton
                      label="Copy link"
                      path={`/me/gift/${gift.code}`}
                      className={giftQuietButtonClass}
                    />
                  )}
                  <CancelGiftButton giftId={gift.id} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
