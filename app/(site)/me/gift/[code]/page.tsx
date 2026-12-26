import type { Metadata } from "next";
import { getBaseUrl } from "@/lib/base-url";
import { hcaAddressPortalUrl, wasHcaFetched } from "@/lib/hca-scopes";
import { getCurrentUserWithRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { isSelfHostedImageUrl } from "@/lib/r2-public-url";
import { findOpenGift } from "@/lib/services/shopGift.service";
import { formatShopGiftCode, normalizeShopGiftCode } from "@/lib/shopGiftCode";
import { isShopRegion } from "@/lib/shop-regions";
import { slackNamesFor } from "@/lib/viewerNames";
import HcaDetailsPrompt from "../../HcaDetailsPrompt";
import MeNav from "../../MeNav";
import AddressHeldNotice from "../../shop/AddressHeldNotice";
import { addAddressHrefFor, loadShopViewer } from "../../shop/loadShopViewer";
import ShopTermsGate from "../../shop/ShopTermsGate";
import GiftCard, { type OpenGiftView } from "./GiftCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "A gift for you",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

async function loadGift(code: string, viewerId: string): Promise<OpenGiftView | null> {
  const gift = await findOpenGift(code);
  if (!gift) return null;
  const sender = await prisma.user.findUnique({
    where: { id: gift.senderId },
    select: { slackId: true },
  });
  const slackNames = await slackNamesFor([sender?.slackId]);
  return {
    itemName: gift.itemName,
    imageUrl: gift.imageUrl,
    selfHosted: isSelfHostedImageUrl(gift.imageUrl),
    quantity: gift.quantity,
    region: isShopRegion(gift.region) ? gift.region : null,
    needsShipping: gift.needsShipping,
    message: gift.message,
    senderName: (sender?.slackId && slackNames.get(sender.slackId)) || "A maker",
    isOwn: gift.senderId === viewerId,
  };
}

export default async function OpenGiftPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ hca?: string; address?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [{ code }, { hca, address: addressParam }] = await Promise.all([params, searchParams]);
  const normalized = normalizeShopGiftCode(code);
  // never put unchecked input in a redirect target
  const returnPath = normalized ? `/me/gift/${formatShopGiftCode(normalized)}` : "/me/gift";

  const [gift, viewer] = await Promise.all([loadGift(code, user.id), loadShopViewer(user.id)]);
  const canRedeem = gift !== null && !gift.isOwn;
  const addressChanged = addressParam === "changed" && !wasHcaFetched(hca);

  return (
    <>
      <MeNav />

      <AddressHeldNotice />

      {canRedeem && addressChanged && (
        <HcaDetailsPrompt redirectTo={returnPath}>
          Changed your address? Fetch it from Hack Club Auth again and then redeem.
        </HcaDetailsPrompt>
      )}

      {canRedeem && !viewer.termsAccepted && <ShopTermsGate />}

      <GiftCard
        code={code}
        gift={gift}
        receiver={{
          region: viewer.makerRegion,
          address: viewer.address,
          phoneNumber: viewer.phoneNumber,
          addAddressHref: addAddressHrefFor({ hca, address: viewer.address, returnPath }),
          changeAddressHref: hcaAddressPortalUrl(`${getBaseUrl()}${returnPath}?address=changed`),
          returnPath,
        }}
      />
    </>
  );
}
