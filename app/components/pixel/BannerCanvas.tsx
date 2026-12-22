'use client';

import { useEffect, useRef } from 'react';
import { bannerPatterns, seedFrom } from '@/lib/profile/bannerPatterns';
import type { Banner } from '@/lib/profile/banners';
import { paintInto, rampWords, withHalfSteps } from '@/lib/profile/pixelPaint';

// a still picture, drawn again only when its size changes
export default function BannerCanvas({
  banner,
  ramp,
  seedText,
  cell = 3
}: {
  banner: Banner;
  ramp: readonly string[];
  seedText: string;
  cell?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    // close flat colours from the middle of the ramp, so the art stays quiet
    const words = rampWords(withHalfSteps(ramp.slice(1, 4)));
    const seed = seedFrom(seedText);
    const draw = () => {
      const width = Math.max(1, Math.ceil(canvas.clientWidth / cell));
      const height = Math.max(1, Math.ceil(canvas.clientHeight / cell));
      canvas.width = width;
      canvas.height = height;
      const values = new Float32Array(width * height);
      const image = context.createImageData(width, height);
      bannerPatterns[banner]({ width, height, seed }, values);
      paintInto(values, words, new Uint32Array(image.data.buffer));
      context.putImageData(image, 0, 0);
    };
    const sizes = new ResizeObserver(draw);
    sizes.observe(canvas);
    return () => sizes.disconnect();
  }, [banner, ramp, seedText, cell]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="block size-full [image-rendering:pixelated]"
    />
  );
}
