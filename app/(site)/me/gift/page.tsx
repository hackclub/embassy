import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUserWithRole } from "@/lib/org";
import { listSentGifts } from "@/lib/services/shopGift.service";
import { slickFocusClass } from "../cardFinish";
import MeHeader from "../MeHeader";
import MeNav from "../MeNav";
import RedeemForm from "./RedeemForm";
import SentGifts from "./SentGifts";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Gifts" };

export default async function GiftsPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const gifts = await listSentGifts(user.id);

  return (
    <>
      <MeNav />

      <Link
        href="/me/shop"
        className={`${slickFocusClass} mb-2 inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-govuk-black hover:underline hover:underline-offset-4 dark:text-white`}
      >
        <ArrowLeftIcon aria-hidden="true" className="size-4" />
        shop
      </Link>

      <MeHeader title="Gifts" subtitle="buy something for a friend, or open a gift from one" />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="lg:order-last">
          <RedeemForm />
        </div>
        <div className="min-w-0 lg:col-span-2">
          <SentGifts gifts={gifts} />
        </div>
      </div>
    </>
  );
}
