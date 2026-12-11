"use client";

import { useCallback, useMemo, useState } from "react";
import { buildSlides } from "./buildSlides";
import StartScreen from "./StartScreen";
import StoryShell from "./StoryShell";
import { BeatContext, useSong } from "./useSong";
import type { WrappedDemo } from "./wrappedDemo";
import type { WrappedStats } from "./wrappedStats";

export default function WrappedExperience({
  stats,
  demo,
  shareUrl = null
}: {
  stats: WrappedStats;
  demo: WrappedDemo | null;
  shareUrl?: string | null;
}) {
  const { begin, muted, toggleMute, setIntensity, subscribeBeat } = useSong();
  const [started, setStarted] = useState(false);
  const slides = useMemo(() => buildSlides(stats), [stats]);

  const start = useCallback(() => {
    begin();
    setStarted(true);
  }, [begin]);

  return (
    <BeatContext.Provider value={subscribeBeat}>
      {started ? (
        <StoryShell
          stats={stats}
          slides={slides}
          shareUrl={shareUrl}
          demo={demo !== null}
          muted={muted}
          onToggleMute={toggleMute}
          onIntensity={setIntensity}
        />
      ) : (
        <StartScreen onStart={start} demo={demo !== null} />
      )}
    </BeatContext.Provider>
  );
}
