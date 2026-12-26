import { StampIcon } from "lucide-react";
import IntentLink from "@/app/components/IntentLink";
import { getCurrentUserWithRole } from "@/lib/org";
import OrderList from "./OrderList";
import OrdersDialog from "./OrdersDialog";
import ShopBrowser from "./ShopBrowser";
import EdgeFade from "./EdgeFade";
import MainItems from "./MainItems";
import TipCard from "./TipCard";
import { loadOwnTipTotal } from "@/lib/services/reviewerTip.service";
import { addAddressHrefFor, loadShopViewer } from "./loadShopViewer";
import { hackatimeLinkBanner } from "@/lib/hackatime-link-messages";
import { stamps } from "./stamps";
import { shopRegionLabels } from "@/lib/shop-regions";
import HcaDetailsPrompt, { hcaNoAddressText } from "../HcaDetailsPrompt";
import { hcaAddressPortalUrl, wasHcaFetched } from "@/lib/hca-scopes";
import { getBaseUrl } from "@/lib/base-url";
import { slickFocusClass, slickPanelClass } from "../cardFinish";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import MeNotice from "../MeNotice";
import ShopTermsGate, { ShopTermsList } from "./ShopTermsGate";
import AddressHeldNotice from "./AddressHeldNotice";

export const dynamic = "force-dynamic";

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ hackatime?: string; category?: string; hca?: string; address?: string; orders?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime, category, hca, address: addressParam, orders: ordersParam } = await searchParams;
  const banner = hackatimeLinkBanner(hackatime);

  const [viewer, tipTotal] = await Promise.all([
    loadShopViewer(user.id),
    loadOwnTipTotal(user.id),
  ]);
  const { entries, balance, address, makerRegion, termsAccepted } = viewer;
  const activeSlug = entries.some((entry) => entry.category === category)
    ? (category ?? null)
    : null;

  const shopPath = activeSlug
    ? `/me/shop?category=${encodeURIComponent(activeSlug)}`
    : "/me/shop";

  const addAddressHref = addAddressHrefFor({ hca, address, returnPath: shopPath });
  const addressChanged = addressParam === "changed" && !wasHcaFetched(hca);

  return (
    <EdgeFade>
      <MeNav />

      <MeHeader
        title="Shop"
        subtitle={
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span>you have</span>
            <span className="inline-flex items-center gap-1 font-bold tabular-nums text-govuk-black dark:text-white">
              <StampIcon aria-hidden="true" className="size-4" />
              {balance} {stamps(balance)}
            </span>
            <span>to spend</span>
            {makerRegion && (
              <>
                <span aria-hidden="true">·</span>
                <span>prices for {shopRegionLabels[makerRegion]}</span>
                <span aria-hidden="true">·</span>
                <a
                  href={hcaAddressPortalUrl(`${getBaseUrl()}/me/shop?address=changed`)}
                  className={`rounded font-medium text-govuk-black underline underline-offset-4 dark:text-white ${slickFocusClass}`}
                >
                  change
                </a>
              </>
            )}
          </span>
        }
      >
        <div className="flex flex-wrap gap-2">
          <IntentLink
            href="/me/gift"
            className={`${slickPanelClass} ${slickFocusClass} inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-medium hover:bg-black/[0.04] dark:hover:bg-white/10`}
          >
            Gifts
          </IntentLink>
          <OrdersDialog startOpen={ordersParam === "open"}>
            <OrderList userId={user.id} />
          </OrdersDialog>
        </div>
      </MeHeader>

      {banner && (
        <MeNotice
          title={banner.title}
          text={banner.text}
          alert={banner.variant === "error"}
        />
      )}

      <AddressHeldNotice />

      {termsAccepted && (makerRegion === null || addressChanged) && (
        <HcaDetailsPrompt redirectTo={shopPath} addAddressHref={addAddressHref}>
          {addAddressHref
            ? hcaNoAddressText
            : makerRegion === null
              ? "Prices depend on where you live. Fetch your address from Hack Club Auth to see what each item costs."
              : "Changed your address? Fetch it from Hack Club Auth again and the prices will follow."}
        </HcaDetailsPrompt>
      )}

      {!termsAccepted && <ShopTermsGate />}

      <MainItems entries={entries} balance={balance}>
        <TipCard balance={balance} total={tipTotal} termsAccepted={termsAccepted} />
      </MainItems>

      {entries.length === 0 ? (
        <p className="py-16 text-center font-polysans text-govuk-text-muted">
          nothing in the shop yet, check back soon
        </p>
      ) : (
        <ShopBrowser
          entries={entries}
          balance={balance}
        />
      )}

      {termsAccepted && (
        <details className={`${slickPanelClass} mt-12 max-w-xl p-4`}>
          <summary className="cursor-pointer text-sm font-medium">
            shop terms you agreed to
          </summary>
          <div className="mt-3">
            <ShopTermsList />
          </div>
        </details>
      )}
    </EdgeFade>
  );
}
