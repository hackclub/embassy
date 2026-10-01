import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import WelcomeForm from "./WelcomeForm";

/** Same-origin paths only — never bounce to //evil or back onto /welcome. */
function safeNext(raw: string | undefined): string {
  if (
    raw &&
    raw.startsWith("/") &&
    !raw.startsWith("//") &&
    raw !== "/welcome" &&
    !raw.startsWith("/welcome?")
  ) {
    return raw;
  }
  return "/me";
}

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/api/auth/signin?callbackUrl=%2Fwelcome");
  const next = safeNext((await searchParams).next);
  // Stale-cookie case: the answer is already stored (another tab, a failed
  // session refresh), so there is nothing to ask — move along.
  const row = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { discoverySource: true },
  });
  if (row?.discoverySource) redirect(next);

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-xl flex-col justify-center px-6 py-16">
      <p className="font-inconsolata text-sm font-bold uppercase tracking-[0.2em] text-pix-purple">
        One quick question
      </p>
      <h1 className="mt-2 font-pixel-hackers text-4xl leading-none text-black sm:text-5xl">
        How did you discover Embassy?
      </h1>
      <p className="mt-3 text-sm text-black/60">
        Asked once — never again. It helps us understand where makers come
        from.
      </p>
      <WelcomeForm next={next} />
    </main>
  );
}
