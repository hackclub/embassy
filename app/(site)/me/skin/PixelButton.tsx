"use client";

import { useState } from "react";
import Link from "next/link";
import { getPixelIndices } from "@/lib/pixel/dither";

type Props = {
  children: React.ReactNode;
  href?: string;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
  variant?: "void" | "ink" | "purple";
  size?: "sm" | "md" | "lg";
  cols?: number;
  count?: number;
  pixelColor?: string;
  pixelColorHover?: string;
  labelColor?: string;
  labelColorHover?: string;
  className?: string;
};

export default function PixelButton({
  children,
  href,
  onClick,
  type = "button",
  disabled,
  variant = "void",
  size = "md",
  cols = 10,
  count = 40,
  pixelColor,
  pixelColorHover,
  labelColor,
  labelColorHover,
  className = "",
}: Props) {
  const [order, setOrder] = useState<number[]>(() =>
    Array.from({ length: count }, (_, i) => i)
  );

  // shuffle once on first interaction: keeps SSR/hydration markup identical
  // while still powering the pixels on in random order
  const [randomized, setRandomized] = useState(false);
  const randomize = () => {
    if (randomized) return;
    setRandomized(true);
    setOrder(getPixelIndices(count));
  };

  const styleVars = {
    "--pixel-cols": cols,
    ...(pixelColor ? { "--pixel-color": pixelColor } : {}),
    ...(pixelColorHover ? { "--pixel-color-hover": pixelColorHover } : {}),
    ...(labelColor ? { "--label-color": labelColor } : {}),
    ...(labelColorHover ? { "--label-color-hover": labelColorHover } : {}),
  } as React.CSSProperties;

  const cls = `pix-btn pix-btn--${size} ${
    variant === "ink" ? "pix-btn--ink" : variant === "purple" ? "pix-btn--purple" : ""
  } ${className}`.trim();

  const handlers = {
    onPointerEnter: randomize,
    onFocus: randomize,
  };

  const inner = (
    <>
      <span className="pix-btn__pixels" aria-hidden="true">
        {order.map((delayIndex, n) => (
          <span key={n} className="pix-btn__pixel" style={{ "--i": delayIndex } as React.CSSProperties} />
        ))}
      </span>
      <span className="pix-btn__label">{children}</span>
    </>
  );

  if (href) {
    return (
      <Link href={href} className={cls} style={styleVars} {...handlers}>
        {inner}
      </Link>
    );
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={cls} style={styleVars} {...handlers}>
      {inner}
    </button>
  );
}
