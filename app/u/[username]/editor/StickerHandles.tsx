'use client';

import { useRef } from 'react';
import { scaledTo, turned } from '@/lib/profile/stickerMoves';
import type { StickerPlacement } from '@/lib/profile/stickers';

const handleClass =
  'pointer-events-auto absolute flex size-8 touch-none items-center justify-center rounded-full border border-black/20 bg-[#fff] text-base leading-none text-[#111] shadow';

function reach(event: React.PointerEvent<HTMLElement>) {
  const box = event.currentTarget.parentElement!.getBoundingClientRect();
  const x = event.clientX - (box.left + box.width / 2);
  const y = event.clientY - (box.top + box.height / 2);
  return { distance: Math.hypot(x, y), angle: (Math.atan2(y, x) * 180) / Math.PI };
}

export default function StickerHandles({
  sticker,
  onChange,
  onRemove
}: {
  sticker: StickerPlacement;
  onChange: (next: StickerPlacement) => void;
  onRemove: () => void;
}) {
  const startRef = useRef({ sticker, distance: 1, angle: 0 });

  const start = (event: React.PointerEvent<HTMLElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    startRef.current = { sticker, ...reach(event) };
  };
  const follow = (
    event: React.PointerEvent<HTMLElement>,
    next: (now: ReturnType<typeof reach>) => StickerPlacement
  ) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) onChange(next(reach(event)));
  };
  const rotate = (event: React.PointerEvent<HTMLElement>) =>
    follow(event, ({ angle }) =>
      turned(startRef.current.sticker, angle - startRef.current.angle)
    );
  const resize = (event: React.PointerEvent<HTMLElement>) =>
    follow(event, ({ distance }) =>
      scaledTo(
        startRef.current.sticker,
        (startRef.current.sticker.scale * distance) / startRef.current.distance
      )
    );

  // pointer only: the sticker itself takes the keys
  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Rotate sticker"
        onPointerDown={start}
        onPointerMove={rotate}
        className={`${handleClass} -top-8 -left-8 cursor-grab`}
      >
        &#8635;
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Delete sticker"
        onClick={onRemove}
        className={`${handleClass} -top-8 -right-8 cursor-pointer`}
      >
        &#215;
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Resize sticker"
        onPointerDown={start}
        onPointerMove={resize}
        className={`${handleClass} -right-8 -bottom-8 cursor-nwse-resize`}
      >
        &#8600;
      </button>
    </>
  );
}
