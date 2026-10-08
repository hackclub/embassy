import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { safeNext } from "@/lib/safe-next";
import WelcomeForm from "./WelcomeForm";

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/api/auth/signin?callbackUrl=%2Fwelcome");
  const next = safeNext((await searchParams).next);
  // Re-check the persisted row on every render: saveDiscoveryAction writes
  // discoverySource before returning { ok }, and the jwt callback re-reads it
  // on every call, so server state converges within one request of the save —
  // even if the client session refresh raced or JS never navigated.
  const row = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { discoverySource: true },
  });
  if (row?.discoverySource) redirect(next);

  return (
    <section className="relative isolate overflow-hidden bg-govuk-grey-1">
      <div className="hero-grid" aria-hidden="true" />
      <div className="relative z-10 mx-auto flex min-h-[70vh] w-full max-w-2xl flex-col justify-center px-6 py-16">
        <h1 className="font-pixel-hackers text-2xl leading-none text-govuk-black sm:text-3xl">
          How did you discover Embassy?
        </h1>
        <WelcomeForm next={next} />
      </div>
    </section>
  );
}
