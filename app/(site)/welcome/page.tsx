import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import WelcomeForm from "./WelcomeForm";

/**
 * Same-origin paths only.
 *
 * Resolved through the URL parser rather than string-prefixed, because browsers
 * treat `\` as `/` for special schemes: a plain `!raw.startsWith("//")` check
 * lets `/\evil.com` through and `Location: /\evil.com` then navigates to
 * https://evil.com/. Comparing the parsed origin is the check that cannot be
 * defeated by an encoding or separator trick.
 */
function safeNext(raw: string | undefined): string {
  if (!raw) return "/me";
  // Cheap rejects first, so the parser only ever sees plausible candidates.
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/me";
  let url: URL;
  try {
    url = new URL(raw, "https://embassy.invalid");
  } catch {
    return "/me";
  }
  if (url.origin !== "https://embassy.invalid") return "/me";
  // Never bounce back onto /welcome: that would re-ask the question forever.
  if (url.pathname === "/welcome") return "/me";
  // Re-emit the parsed form so `\` and dot segments are already normalised.
  return `${url.pathname}${url.search}${url.hash}`;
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
