"use client";

import { beatsPerMinute } from "./wrappedSong";
import { range } from "./wrappedFormat";

const roundButton =
  "grid size-10 place-items-center focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-current";

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function CloseLink() {
  return (
    <a href="/me" aria-label="close wrapped and go back home" className={roundButton}>
      <Icon>
        <path d="M6 6l12 12M18 6L6 18" />
      </Icon>
    </a>
  );
}

function Equalizer({ active }: { active: boolean }) {
  return (
    <span aria-hidden="true" className="flex h-5 items-end gap-[3px]">
      {range(4).map((position) => (
        <span
          key={position}
          className="wrapped-bars h-full w-[3px] bg-current"
          style={{
            animationDuration: `${(60000 / beatsPerMinute) * (2 + (position % 2))}ms`,
            animationDelay: `${position * -140}ms`,
            animationPlayState: active ? "running" : "paused"
          }}
        />
      ))}
    </span>
  );
}

export default function TopBar({
  demo,
  muted,
  paused,
  onToggleMute,
  onTogglePause
}: {
  demo: boolean;
  muted: boolean;
  paused: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
}) {
  return (
    <div className="absolute inset-x-3 top-6 z-30 flex items-center justify-between">
      <div className="flex items-center gap-2">
        {demo ? (
          <span className="rounded-full border-2 border-current px-3 py-0.5 text-xs font-bold">demo data</span>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <div className="px-2">
          <Equalizer active={!muted && !paused} />
        </div>
        <button
          type="button"
          aria-pressed={paused}
          aria-label={paused ? "resume story" : "pause story"}
          onClick={onTogglePause}
          className={roundButton}
        >
          <Icon>{paused ? <path d="M8 5l11 7-11 7z" /> : <path d="M9 5v14M15 5v14" />}</Icon>
        </button>
        <button
          type="button"
          aria-pressed={muted}
          aria-label={muted ? "unmute music" : "mute music"}
          onClick={onToggleMute}
          className={roundButton}
        >
          <Icon>
            <path d="M4 9h4l5-4v14l-5-4H4z" />
            {muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M17 8c2 2 2 6 0 8M20 5c4 4 4 10 0 14" />}
          </Icon>
        </button>
        <CloseLink />
      </div>
    </div>
  );
}
