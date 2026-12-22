"use client";

import Image from "next/image";
import { useCallback, useState } from "react";

const sampleSize = 16;

// photos and game art have solid corners, cut-out products have see-through ones
function isFullPicture(picture: HTMLImageElement): boolean {
  if (picture.naturalWidth < picture.naturalHeight * 1.2) return false;
  const canvas = document.createElement("canvas");
  canvas.width = sampleSize;
  canvas.height = sampleSize;
  const context = canvas.getContext("2d");
  if (!context) return false;
  try {
    context.drawImage(picture, 0, 0, sampleSize, sampleSize);
    const { data } = context.getImageData(0, 0, sampleSize, sampleSize);
    const last = sampleSize - 1;
    const corners = [0, last, last * sampleSize, sampleSize * sampleSize - 1];
    return corners.every((pixel) => (data[pixel * 4 + 3] ?? 0) > 240);
  } catch {
    // the browser won't let us read pictures from other sites
    return false;
  }
}

export default function ItemPicture({
  src,
  alt,
  sizes,
  selfHosted,
  eager = false,
  paddingClass,
  className = "",
}: {
  src: string;
  alt: string;
  sizes: string;
  selfHosted: boolean;
  eager?: boolean;
  paddingClass: string;
  className?: string;
}) {
  const [fills, setFills] = useState(false);
  // a cached picture can finish loading before react attaches onLoad
  const checkLoaded = useCallback((picture: HTMLImageElement | null) => {
    if (picture?.complete && picture.naturalWidth > 0) setFills(isFullPicture(picture));
  }, []);

  return (
    <Image
      ref={checkLoaded}
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      loading={eager ? "eager" : "lazy"}
      draggable={false}
      unoptimized={selfHosted}
      data-fills={fills}
      onLoad={(event) => setFills(isFullPicture(event.currentTarget))}
      className={`select-none ${fills ? "object-cover" : `object-contain ${paddingClass}`} ${className}`}
    />
  );
}
