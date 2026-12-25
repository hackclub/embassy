"use client";

import Image from "next/image";
import { useCallback, useState } from "react";

const sampleSize = 16;

// a square picture with solid corners is a card photographed on a plain square
function isSquarePhoto(picture: HTMLImageElement): boolean {
  if (Math.abs(picture.naturalWidth / picture.naturalHeight - 1) > 0.05) return false;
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

export default function MainPicture({
  src,
  selfHosted,
  canCrop,
}: {
  src: string;
  selfHosted: boolean;
  canCrop: boolean;
}) {
  const [cropped, setCropped] = useState(false);
  const check = useCallback(
    (picture: HTMLImageElement) => setCropped(canCrop && isSquarePhoto(picture)),
    [canCrop],
  );
  // a cached picture can finish loading before react attaches onLoad
  const checkLoaded = useCallback(
    (picture: HTMLImageElement | null) => {
      if (picture?.complete && picture.naturalWidth > 0) check(picture);
    },
    [check],
  );

  return (
    <span className="absolute inset-0 flex items-center justify-center p-3">
      <span
        className={`relative block transition-transform duration-300 group-hover:-translate-y-1.5 group-hover:rotate-0 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 ${
          cropped
            ? "aspect-[8/5] w-[88%] max-w-sm -rotate-6 overflow-hidden rounded-xl shadow-[6px_8px_0_rgba(0,0,0,0.35)] motion-reduce:group-hover:-rotate-6"
            : "h-full w-full -rotate-6 drop-shadow-[6px_8px_0_rgba(0,0,0,0.45)] motion-reduce:group-hover:-rotate-6"
        }`}
      >
        <Image
          ref={checkLoaded}
          src={src}
          alt=""
          fill
          sizes="(min-width: 1024px) 420px, (min-width: 768px) 50vw, calc(100vw - 56px)"
          loading="eager"
          draggable={false}
          unoptimized={selfHosted}
          onLoad={(event) => check(event.currentTarget)}
          className={cropped ? "scale-[1.08] object-cover" : "object-contain"}
        />
      </span>
    </span>
  );
}
