import type { ReactNode } from "react";
import pixel from "@/app/components/pixel/pixel.module.css";
import Move from "./Move";
import MakerLink from "../MakerLink";

// your row reaches a little past the others, so its words stay in line with theirs
const mine = `${pixel.stepSmall} -mx-2 px-2 sm:-mx-3 sm:px-3`;

export default function BoardRow({
  rank,
  move = 0,
  avatar,
  name,
  note,
  current,
  isYou = false,
  pinned = false,
  handle,
}: {
  rank: number | null;
  move?: number;
  avatar: ReactNode;
  name: string;
  note?: ReactNode;
  current: number;
  isYou?: boolean;
  pinned?: boolean;
  handle?: string;
}) {
  return (
    <div
      className={`flex items-center gap-[9px] sm:gap-3 ${
        pinned ? "h-[54px]" : "min-h-10"
      } ${
        isYou
          ? `${mine} bg-[color-mix(in_srgb,var(--silhouette)_8%,var(--panel))]`
          : ""
      }`}
    >
      <span className="w-5 shrink-0 text-right font-departure text-[11px] text-govuk-text-muted tabular-nums">
        <span className="sr-only">Place </span>
        {rank ?? "–"}
      </span>
      <span className="flex min-w-[22px] shrink-0">
        <Move by={move} />
      </span>
      {/* the name is the link a keyboard stops on, the picture only repeats it */}
      <MakerLink handle={handle} className="flex shrink-0" tabIndex={-1} aria-hidden="true">
        {avatar}
      </MakerLink>
      <span className="min-w-0 flex-1">
        <MakerLink handle={handle} className="block w-fit max-w-full truncate text-sm leading-tight">
          {name}
        </MakerLink>
        {note}
      </span>
      <span className="w-9 shrink-0 text-right font-departure text-[11px] tabular-nums">
        <span aria-hidden="true">{current}d</span>
        <span className="sr-only">
          {current} {current === 1 ? "day" : "days"}
        </span>
      </span>
    </div>
  );
}
