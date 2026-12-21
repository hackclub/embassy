"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { formatSeconds } from "./formatSeconds";

type LapseClip = {
  id: string;
  name: string;
  durationSeconds: number;
  thumbnailUrl?: string;
  attached: boolean;
  attachedEntryId: string | null;
};

type LapseClipList =
  | { status: "loading" }
  | { status: "unconfigured" }
  | { status: "notLinked"; expired: boolean }
  | { status: "unavailable" }
  | { status: "ready"; clips: LapseClip[] };

// mirrors lapseMaxClipsPerEntry on the server, which also enforces it
const maxClips = 10;

// each state carries its own colours: putting both on one element lets css order pick the winner
const tileClass =
  "rounded-xl border p-2 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue";
const tileOff = `${tileClass} border-black/10 bg-white/60 hover:border-govuk-blue/60 dark:border-white/10 dark:bg-white/[0.05] dark:hover:border-govuk-blue/60`;
const tileOn = `${tileClass} border-govuk-blue bg-govuk-blue/[0.06] ring-2 ring-govuk-blue dark:border-govuk-blue dark:bg-govuk-blue/15`;
const tileTaken = `${tileClass} border-black/10 bg-white/60 opacity-50 dark:border-white/10 dark:bg-white/[0.05]`;

function clipFromRow(row: unknown): LapseClip | null {
  if (!row || typeof row !== "object") return null;
  const body = row as Record<string, unknown>;
  if (typeof body.id !== "string" || !body.id) return null;
  const duration = Number(body.durationSeconds);
  if (!Number.isFinite(duration) || duration < 0) return null;
  return {
    id: body.id,
    name: typeof body.name === "string" ? body.name : "",
    durationSeconds: Math.round(duration),
    ...(typeof body.thumbnailUrl === "string" && body.thumbnailUrl
      ? { thumbnailUrl: body.thumbnailUrl }
      : {}),
    attached: body.attached === true,
    attachedEntryId:
      typeof body.attachedEntryId === "string" ? body.attachedEntryId : null,
  };
}

function listFromResponse(body: unknown): LapseClipList {
  if (!body || typeof body !== "object") return { status: "unavailable" };
  const read = body as Record<string, unknown>;
  if (read.configured !== true) return { status: "unconfigured" };
  if (read.linked !== true) {
    return { status: "notLinked", expired: read.expired === true };
  }
  if (read.unavailable === true) return { status: "unavailable" };
  if (!Array.isArray(read.timelapses)) return { status: "unavailable" };
  const clips = read.timelapses
    .map(clipFromRow)
    .filter((clip): clip is LapseClip => clip !== null);
  return { status: "ready", clips };
}

function ClipTile({
  clip,
  selected,
  taken,
  onToggle,
}: {
  clip: LapseClip;
  selected: boolean;
  taken: boolean;
  onToggle: (clip: LapseClip) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={taken}
      onClick={() => onToggle(clip)}
      className={taken ? tileTaken : selected ? tileOn : tileOff}
    >
      {clip.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={clip.thumbnailUrl}
          alt={clip.name || "Lapse timelapse thumbnail"}
          loading="lazy"
          className="aspect-video w-full rounded-lg object-cover"
        />
      ) : (
        <span className="flex aspect-video w-full items-center justify-center rounded-lg bg-black/[0.06] text-xs text-govuk-text-muted dark:bg-white/[0.06]">
          no thumbnail
        </span>
      )}
      <span className="mt-1.5 block truncate text-xs font-medium">
        {clip.name || "Untitled timelapse"}
      </span>
      <span className="block text-xs tabular-nums text-govuk-text-muted">
        {taken
          ? "in another entry"
          : selected
            ? `✓ attached · ${formatSeconds(clip.durationSeconds)}`
            : formatSeconds(clip.durationSeconds)}
      </span>
    </button>
  );
}

export default function LapsePicker({
  selected,
  onChange,
  editingEntryId,
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
  editingEntryId: string | null;
}) {
  const [clips, setClips] = useState<LapseClipList>({ status: "loading" });
  const [loadCount, setLoadCount] = useState(0);
  const pathname = usePathname();
  const connectHref = `/api/lapse/authorize?returnTo=${encodeURIComponent(pathname)}`;

  useEffect(() => {
    let cancelled = false;
    async function loadClips() {
      setClips({ status: "loading" });
      try {
        const response = await fetch("/api/lapse/timelapses", {
          cache: "no-store",
        });
        if (!response.ok) {
          if (!cancelled) setClips({ status: "unavailable" });
          return;
        }
        const body = await response.json();
        if (!cancelled) setClips(listFromResponse(body));
      } catch {
        if (!cancelled) setClips({ status: "unavailable" });
      }
    }
    void loadClips();
    return () => {
      cancelled = true;
    };
  }, [loadCount]);

  function toggle(clip: LapseClip) {
    if (selected.includes(clip.id)) {
      onChange(selected.filter((id) => id !== clip.id));
      return;
    }
    if (selected.length >= maxClips) return;
    onChange([...selected, clip.id]);
  }

  const readyClips = clips.status === "ready" ? clips.clips : [];
  const selectedSeconds = readyClips
    .filter((clip) => selected.includes(clip.id))
    .reduce((sum, clip) => sum + clip.durationSeconds, 0);

  return (
    <div>
      <p className="gl-label">
        Lapse clips{" "}
        <span className="gl-hint">(up to {maxClips} per entry)</span>
      </p>

      {clips.status === "loading" && (
        <p className="gl-hint" role="status">
          Loading your Lapse clips…
        </p>
      )}

      {clips.status === "unconfigured" && (
        <p className="gl-hint">Lapse login is not set up.</p>
      )}

      {clips.status === "notLinked" && (
        <div>
          <p className="gl-hint">
            {clips.expired
              ? "Your Lapse connection expired. Reconnect Lapse to pick your clips."
              : "Connect Lapse to attach the timelapse you recorded for this session."}
          </p>
          <a
            href={connectHref}
            className="mt-2 inline-block rounded-xl bg-govuk-black px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:bg-[#ecebe8] dark:text-[#0b0c0c]"
          >
            {clips.expired ? "Reconnect Lapse" : "Connect Lapse"}
          </a>
        </div>
      )}

      {clips.status === "unavailable" && (
        <div>
          <p className="gl-hint">Could not load your Lapse clips right now.</p>
          <button
            type="button"
            onClick={() => setLoadCount(loadCount + 1)}
            className="mt-1 text-sm underline underline-offset-4 hover:opacity-80 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
          >
            Try again
          </button>
        </div>
      )}

      {clips.status === "ready" && clips.clips.length === 0 && (
        <p className="gl-hint">
          No timelapses in your Lapse account yet. Record your next session with
          Lapse, then attach it here.
        </p>
      )}

      {clips.status === "ready" && clips.clips.length > 0 && (
        <div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {clips.clips.map((clip) => (
              <ClipTile
                key={clip.id}
                clip={clip}
                selected={selected.includes(clip.id)}
                taken={clip.attached && clip.attachedEntryId !== editingEntryId}
                onToggle={toggle}
              />
            ))}
          </div>
          <p className="gl-hint mt-2 tabular-nums">
            {selected.length}/{maxClips} selected
            {selected.length > 0
              ? ` · ${formatSeconds(selectedSeconds)} of Lapse time`
              : ""}
          </p>
        </div>
      )}
    </div>
  );
}
