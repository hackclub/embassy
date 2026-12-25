import type { Metadata } from "next";
import { getBaseUrl } from "@/lib/base-url";

const descriptionLimit = 200;

export function publicPageMetadata({
  title,
  description,
  imageUrl = null,
  imageSize,
}: {
  title: string;
  description: string;
  imageUrl?: string | null;
  // for a picture made to be shown large
  imageSize?: { width: number; height: number; alt: string };
}): Metadata {
  const flat = description.replace(/\s+/g, " ").trim();
  const summary =
    flat.length > descriptionLimit
      ? `${flat.slice(0, descriptionLimit - 1).trimEnd()}…`
      : flat;
  const url = imageUrl ? new URL(imageUrl, getBaseUrl()).toString() : null;
  const images = url ? [imageSize ? { url, ...imageSize } : url] : [];
  return {
    title,
    description: summary,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    openGraph: { title, description: summary, type: "website", images },
    twitter: {
      card: imageUrl ? "summary_large_image" : "summary",
      title,
      description: summary,
      images,
    },
  };
}
