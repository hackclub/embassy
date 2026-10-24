import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import UnsubscribeClient from "./UnsubscribeClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Update DMs from Embassy",
  robots: { index: false, follow: false },
};

export default async function UnsubscribePage() {
  const current = await getCurrentUserWithRole();
  if (!current) redirect("/auth/signin?callbackUrl=%2Funsubscribe");

  const user = await prisma.user.findUnique({
    where: { id: current.id },
    select: { slackId: true, slackDmConsent: true },
  });

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-5 px-6 py-16">
      <h1 className="text-2xl font-semibold">Update DMs from Embassy</h1>
      {!user?.slackId ? (
        <p className="text-sm">
          Link your Slack account on your Embassy profile first, then open this page again.
        </p>
      ) : (
        <UnsubscribeClient initiallyOff={user.slackDmConsent === "DENIED"} />
      )}
    </main>
  );
}
