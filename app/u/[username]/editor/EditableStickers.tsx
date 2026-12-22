'use client';

import { useRef } from 'react';
import { movedTo, scaledTo, turned } from '@/lib/profile/stickerMoves';
import {
  emojiNameOf,
  stickers as catalogue,
  type StickerPlacement
} from '@/lib/profile/stickers';
import StickerLayer from '../StickerLayer';
import { stickerStyle } from '../stickerStyle';
import StickerHandles from './StickerHandles';

const steps: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
};

// how close to the page edge a dragged sticker's middle may get, and where scrolling starts
const inset = 32;
const scrollEdge = 48;

export default function EditableStickers({
  stickers,
  selected,
  onSelect,
  onChange,
  onRemove
}: {
  stickers: StickerPlacement[];
  selected: number | null;
  onSelect: (index: number) => void;
  onChange: (index: number, next: StickerPlacement) => void;
  onRemove: (index: number) => void;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  // from the pointer to the sticker's middle, so it does not jump when picked up
  const grabRef = useRef({ x: 0, y: 0 });

  const grab = (index: number, event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    grabRef.current = {
      x: box.left + box.width / 2 - event.clientX,
      y: box.top + box.height / 2 - event.clientY
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect(index);
  };

  const drag = (index: number, event: React.PointerEvent<HTMLElement>) => {
    const layer = layerRef.current;
    const page = layer?.closest('main');
    if (!layer || !page || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (event.clientY < scrollEdge) window.scrollBy(0, -12);
    else if (event.clientY > window.innerHeight - scrollEdge) window.scrollBy(0, 12);
    const column = layer.getBoundingClientRect();
    const bounds = page.getBoundingClientRect();
    const within = (value: number, low: number, high: number) =>
      Math.min(high - inset, Math.max(low + inset, value));
    const left = within(event.clientX + grabRef.current.x, bounds.left, bounds.right);
    const top = within(event.clientY + grabRef.current.y, bounds.top, bounds.bottom);
    onChange(
      index,
      movedTo(
        stickers[index]!,
        ((left - column.left) / column.width) * 100,
        ((top - column.top) / column.height) * 100
      )
    );
  };

  const press = (index: number, event: React.KeyboardEvent) => {
    const sticker = stickers[index]!;
    const step = steps[event.key];
    const far = event.shiftKey ? 5 : 1;
    if (step) {
      onChange(index, movedTo(sticker, sticker.x + step[0] * far, sticker.y + step[1] * far));
    } else if (event.key === 'r' || event.key === 'R') {
      onChange(index, turned(sticker, event.shiftKey ? -15 : 15));
    } else if (event.key === '+' || event.key === '=') {
      onChange(index, scaledTo(sticker, sticker.scale + 0.1));
    } else if (event.key === '-') onChange(index, scaledTo(sticker, sticker.scale - 0.1));
    else if (event.key === 'Delete' || event.key === 'Backspace') onRemove(index);
    else return;
    event.preventDefault();
  };

  return (
    <>
      <StickerLayer stickers={stickers} />
      {/* the art sits under the content, so what you grab is a second layer above it */}
      <div ref={layerRef} className="pointer-events-none absolute inset-0 z-30">
        {stickers.map((placement, index) => (
          <div
            key={index}
            className={`absolute aspect-square ${selected === index ? 'z-10' : ''}`}
            style={stickerStyle(placement)}
          >
            <button
              type="button"
              aria-label={`${emojiNameOf(placement.sticker) ?? catalogue.find(({ id }) => id === placement.sticker)?.label} sticker. Arrows move, R rotates, plus and minus resize, Delete removes.`}
              aria-pressed={selected === index}
              onPointerDown={(event) => grab(index, event)}
              onPointerMove={(event) => drag(index, event)}
              onFocus={() => onSelect(index)}
              onKeyDown={(event) => press(index, event)}
              className={`pointer-events-auto block size-full cursor-grab touch-none active:cursor-grabbing ${selected === index ? 'outline-2 outline-offset-2 outline-current outline-dashed' : ''}`}
            />
            {selected === index ? (
              <StickerHandles
                sticker={placement}
                onChange={(next) => onChange(index, next)}
                onRemove={() => onRemove(index)}
              />
            ) : null}
          </div>
        ))}
      </div>
    </>
  );
}
