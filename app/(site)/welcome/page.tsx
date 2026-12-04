import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { safeNext } from "@/lib/safe-next";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import {
  canStillBeReferred,
  normalizeReferralCode,
  referralCookieName,
} from "@/lib/referrals";
import WelcomeForm from "./WelcomeForm";

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/auth/signin?callbackUrl=%2Fwelcome");
  const next = safeNext((await searchParams).next);
  const row = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      discoverySource: true,
      createdAt: true,
      referredBy: { select: { referrer: { select: { slackId: true } } } },
    },
  });
  if (row?.discoverySource) redirect(next);

  const invitedBy = row?.referredBy
    ? ((await fetchSlackDisplayName(row.referredBy.referrer.slackId)) ?? "A friend")
    : null;
  const canEnterReferralCode = row
    ? !row.referredBy && canStillBeReferred(row.createdAt)
    : false;
  const suggestedReferralCode = canEnterReferralCode
    ? normalizeReferralCode((await cookies()).get(referralCookieName)?.value)
    : null;

  return (
    <section className="relative isolate overflow-hidden bg-govuk-grey-1">
      <div className="hero-grid" aria-hidden="true" />
      <div className="relative z-10 mx-auto flex min-h-[70vh] w-full max-w-2xl flex-col justify-center px-6 py-16">
        <h1 className="font-pixel-hackers text-2xl leading-none text-govuk-black sm:text-3xl">
          How did you discover Embassy?
        </h1>
        <WelcomeForm
          next={next}
          invitedBy={invitedBy}
          canEnterReferralCode={canEnterReferralCode}
          suggestedReferralCode={suggestedReferralCode}
        />
      </div>
    </section>
  );
}
