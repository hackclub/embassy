"use client";

import { useEffect, useMemo, useState } from "react";

/** Structural shape of one row from /api/lapse/timelapses (a Lapse timelapse). */
export type LapsePickerItem = {
  id: string;
  title: string;
  thumbnailUrl: string | null;
  createdAt: number;
  duration: number;
};

/** An already-attached lapse, from a saved entry's frozen evidence. */
export type LapseSelection = { id: string; title: string };

/** One page from the Lapse API, normalised away from HTTP status codes. */
type LapsePage =
  | { kind: "ok"; items: LapsePickerItem[]; nextCursor: string | null }
  | { kind: "error"; message: string }
  | { kind: "unlinked" }
  | { kind: "unconfigured" };

function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

export default function LapsePicker({
  fieldName = "lapseIds",
  initialItems = [],
  takenIds = [],
}: {
  fieldName?: string;
  initialItems?: LapseSelection[];
  /** IDs already attached to other journals — shown but not selectable. */
  takenIds?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<LapsePickerItem[]>([]);
  // Seeded with what the entry already has, so editing never silently drops
  // attachments the maker never touched.
  const [selected, setSelected] = useState<LapseSelection[]>(initialItems);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "error" | "unlinked" | "unconfigured">("idle");
  const [error, setError] = useState<string | null>(null);

  /**
   * I/O only — no state. Keeping the fetch separate from the state it produces
   * is what lets the open-effect and the click handlers share one code path
   * without the effect setting state synchronously.
   */
  async function fetchPage(nextCursor?: string): Promise<LapsePage> {
    const url = nextCursor
      ? `/api/lapse/timelapses?cursor=${encodeURIComponent(nextCursor)}`
      : "/api/lapse/timelapses";
    const res = await fetch(url, { cache: "no-store" });
    if (res.status === 401) return { kind: "unlinked" };
    if (res.status === 503) return { kind: "unconfigured" };
    const data = (await res.json()) as {
      timelapses?: LapsePickerItem[];
      nextCursor?: string | null;
      error?: string;
    };
    if (!res.ok) {
      if (data.error === "link_required") return { kind: "unlinked" };
      if (data.error === "unconfigured") return { kind: "unconfigured" };
      return {
        kind: "error",
        message: typeof data.error === "string" ? data.error : "Couldn't load lapses.",
      };
    }
    return {
      kind: "ok",
      items: data.timelapses ?? [],
      nextCursor: data.nextCursor ?? null,
    };
  }

  function applyPage(page: LapsePage, nextCursor?: string) {
    if (page.kind === "unlinked") return setStatus("unlinked");
    if (page.kind === "unconfigured") return setStatus("unconfigured");
    if (page.kind === "error") {
      setStatus("error");
      setError(page.message);
      return;
    }
    setItems((prev) => (nextCursor ? [...prev, ...page.items] : page.items));
    setCursor(page.nextCursor);
    setStatus("idle");
    setError(null);
  }

  /** User-initiated fetch: the click already announced the loading state. */
  async function load(nextCursor?: string) {
    try {
      applyPage(await fetchPage(nextCursor), nextCursor);
    } catch {
      setStatus("error");
      setError("Couldn't reach Lapse. Try again.");
    }
  }

  useEffect(() => {
    // The toggle parks us in "loading" before flipping `open`, so this is the
    // single place the first page is fetched.
    if (!open || items.length > 0 || status !== "loading") return;
    let cancelled = false;
    void (async () => {
      let page: LapsePage;
      try {
        page = await fetchPage();
      } catch {
        page = { kind: "error", message: "Couldn't reach Lapse. Try again." };
      }
      if (!cancelled) applyPage(page);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const taken = useMemo(() => new Set(takenIds), [takenIds]);

  function toggle(item: LapseSelection) {
    if (taken.has(item.id) && !selected.some((s) => s.id === item.id)) return;
    setSelected((prev) => {
      if (prev.some((s) => s.id === item.id)) return prev.filter((s) => s.id !== item.id);
      if (prev.length >= 8) return prev;
      return [...prev, item];
    });
  }

  return (
    <div className="jrnl-lapse">
      <input type="hidden" name={fieldName} value={selected.map((s) => s.id).join(",")} />
      <button
        type="button"
        onClick={() => {
          if (!open) setStatus("loading");
          setOpen((o) => !o);
        }}
        className="jrnl-tools-note underline underline-offset-4"
        aria-expanded={open}
      >
        {selected.length === 0 ? "+ lapse" : `lapses · ${selected.length} attached`}
      </button>

      {selected.length > 0 && (
        <ul className="jrnl-lapse-selected" role="list">
          {selected.map((s) => (
            <li key={s.id} className="jrnl-lapse-chip">
              <span>{s.title}</span>
              <button type="button" onClick={() => toggle(s)} aria-label={`Remove ${s.title}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="jrnl-lapse-panel" role="dialog" aria-label="Attach lapses">
          {status === "unconfigured" ? (
            <p className="jrnl-lapse-note">
              Lapse linking is not set up in this environment yet — attach a lapse once the
              keys are configured.
            </p>
          ) : status === "unlinked" ? (
            <p className="jrnl-lapse-note">
              Link Lapse to browse your timelapses.{" "}
              <a href="/api/lapse/authorize">Connect Lapse</a>
            </p>
          ) : status === "error" ? (
            <p role="alert" className="jrnl-lapse-note">
              {error}{" "}
              <button
                type="button"
                onClick={() => {
                  setStatus("loading");
                  setError(null);
                  void load();
                }}
                className="underline underline-offset-4"
              >
                Retry
              </button>
            </p>
          ) : items.length === 0 && status === "loading" ? (
            <p className="jrnl-lapse-note">Loading your lapses…</p>
          ) : items.length === 0 ? (
            <p className="jrnl-lapse-note">
              No published lapses yet — record one in Lapse, then come back.
            </p>
          ) : (
            <>
              <ul className="jrnl-lapse-grid" role="list">
                {items.map((item) => {
                  const active = selected.some((s) => s.id === item.id);
                  const isTaken = taken.has(item.id) && !active;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => toggle(item)}
                        aria-pressed={active}
                        disabled={isTaken}
                        title={isTaken ? "Already attached to another journal" : undefined}
                        className={active ? "jrnl-lapse-card jrnl-lapse-card--on" : "jrnl-lapse-card"}
                        style={isTaken ? { opacity: 0.45 } : undefined}
                      >
                        {item.thumbnailUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.thumbnailUrl} alt="" loading="lazy" />
                        ) : (
                          <span className="jrnl-lapse-thumb" aria-hidden="true">⏳</span>
                        )}
                        <span className="jrnl-lapse-title">{item.title}</span>
                        <span className="jrnl-lapse-meta">
                          {isTaken ? (
                            "attached elsewhere"
                          ) : (
                            <>
                              {new Date(item.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                              {" · "}
                              {formatDuration(item.duration)}
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {cursor && (
                <button
                  type="button"
                  onClick={() => {
                    setStatus("loading");
                    void load(cursor);
                  }}
                  disabled={status === "loading"}
                  className="jrnl-lapse-more"
                >
                  {status === "loading" ? "Loading…" : "Load more"}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
