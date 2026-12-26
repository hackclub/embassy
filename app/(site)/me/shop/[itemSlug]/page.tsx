import { ArrowLeftIcon } from "lucide-react";
import IntentLink from "@/app/components/IntentLink";
import { notFound, redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import { getBaseUrl } from "@/lib/base-url";
import { hcaAddressPortalUrl, wasHcaFetched } from "@/lib/hca-scopes";
import { getGiftOptions } from "@/lib/services/shopGift.service";
import { shopRegionLabels } from "@/lib/shop-regions";
import { slickFocusClass, slickPanelClass } from "../../cardFinish";
import HcaDetailsPrompt from "../../HcaDetailsPrompt";
import MeHeader from "../../MeHeader";
import MeNav from "../../MeNav";
import GoalCard from "../../goal/GoalCard";
import AddressHeldNotice from "../AddressHeldNotice";
import BuyItemForm from "../BuyItemForm";
import ItemPicture from "../ItemPicture";
import PixelChain from "../PixelChain";
import { addAddressHrefFor, loadShopViewer } from "../loadShopViewer";
import ShopTermsGate from "../ShopTermsGate";
import { workHours } from "../workHours";

export const dynamic = "force-dynamic";

export default async function ShopItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemSlug: string }>;
  searchParams: Promise<{ hca?: string; address?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [{ itemSlug }, { hca, address: addressParam }] = await Promise.all([
    params,
    searchParams,
  ]);
  const {
    entries,
    balance,
    address,
    phoneNumber,
    makerRegion,
    termsAccepted,
  } = await loadShopViewer(user.id);
  const item = entries.find((entry) => entry.slug === itemSlug || entry.id === itemSlug);
  if (!item) notFound();
  if (item.slug !== itemSlug) redirect(`/me/shop/${item.slug}`);
  const giftOptions = await getGiftOptions(item.id);

  const returnPath = `/me/shop/${item.slug}`;
  const addressChanged = addressParam === "changed" && !wasHcaFetched(hca);
  const details = [
    item.maxPerUser < 0 ? null : `${item.maxPerUser} per person`,
    item.price === null ? null : workHours(item.price),
  ]
    .filter(Boolean)
    .join(" · ");

  const picture = (
    <div
      className={`${slickPanelClass} relative flex aspect-[4/3] items-center justify-center overflow-hidden has-data-[fills=true]:aspect-[460/215]`}
    >
      {item.imageUrl ? (
        <ItemPicture
          src={item.imageUrl}
          alt={item.name}
          sizes="(min-width: 1024px) 66vw, 100vw"
          selfHosted={item.selfHosted}
          eager
          paddingClass="p-6"
        />
      ) : (
        <span className="px-3 text-center text-sm text-govuk-text-muted">
          No picture yet
        </span>
      )}
      {item.locked && <PixelChain />}
    </div>
  );

  return (
    <>
      <MeNav />

      <IntentLink
        href="/me/shop"
        className={`${slickFocusClass} mb-2 inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-govuk-black hover:underline hover:underline-offset-4 dark:text-white`}
      >
        <ArrowLeftIcon aria-hidden="true" className="size-4" />
        shop
      </IntentLink>

      <MeHeader title={item.name} subtitle={details || undefined} />

      <AddressHeldNotice />

      {termsAccepted && addressChanged && (
        <HcaDetailsPrompt redirectTo={returnPath}>
          Changed your address? Fetch it from Hack Club Auth again and the prices
          will follow.
        </HcaDetailsPrompt>
      )}

      {!termsAccepted && <ShopTermsGate />}

      <GoalCard userId={user.id} itemId={item.id} className="mb-4" />

      {termsAccepted ? (
        <BuyItemForm
          item={item}
          picture={picture}
          balance={balance}
          address={address}
          phoneNumber={phoneNumber}
          addAddressHref={addAddressHrefFor({ hca, address, returnPath })}
          returnPath={returnPath}
          giftOptions={giftOptions}
          makerRegion={makerRegion}
          regionLabel={makerRegion ? shopRegionLabels[makerRegion] : null}
          changeAddressHref={hcaAddressPortalUrl(
            `${getBaseUrl()}${returnPath}?address=changed`,
          )}
        />
      ) : (
        <div className="lg:w-2/3">{picture}</div>
      )}
    </>
  );
}
