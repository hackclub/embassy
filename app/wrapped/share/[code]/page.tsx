import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBaseUrl } from "@/lib/base-url";
import { shareDescription, shareImageSize, shareTitle } from "../../shareText";
import WrappedPoster from "../../WrappedPoster";
import { loadShared } from "./loadShared";

type ShareProps = { params: Promise<{ code: string }> };

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: ShareProps): Promise<Metadata> {
  const { code } = await params;
  const shared = await loadShared(code);
  if (!shared) return { title: "Wrapped", robots: { index: false } };

  const title = shareTitle(shared.ownerName);
  const description = shareDescription(shared.stats);
  const pageUrl = `${getBaseUrl()}/wrapped/share/${encodeURIComponent(code)}`;
  const image = { url: `${pageUrl}/image`, ...shareImageSize, alt: `${title}: ${description}` };

  return {
    title,
    description,
    robots: { index: false },
    openGraph: { type: "website", url: pageUrl, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] }
  };
}

export default async function SharedWrappedPage({ params }: ShareProps) {
  const { code } = await params;
  const shared = await loadShared(code);
  if (!shared) notFound();

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-[#1E3264] px-4 py-10 text-[#CDF564]">
      <h1 className="wrapped-display text-center text-4xl leading-[0.95] sm:text-5xl">
        {shareTitle(shared.ownerName)}
      </h1>
      <div className="w-full max-w-[480px]">
        <WrappedPoster stats={shared.stats} />
      </div>
      <Link
        href="/wrapped"
        className="rounded-full bg-[#CDF564] px-6 py-3 text-base font-bold text-[#1E3264] transition-transform hover:scale-105 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#CDF564]"
      >
        see your own wrapped
      </Link>
    </main>
  );
}
