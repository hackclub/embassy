"use client";

import { useEffect, useMemo, useState } from "react";

export type LapsePickerItem = {
  id: string;
  title: string;
  thumbnailUrl: string | null;
  createdAt: number;
  duration: number;
};

export type LapseSelection = { id: string; title: string };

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
  // Controlled mode: when `selected`/`onSelect` are provided, selection state
  // lives in the parent so two presentations (toolbar + full pane) can share
  // one draft. `expanded` renders the browser inline without the toggle.
  // `bare` skips the hidden form field: use it for a sibling pane that
  // shares the draft but never submits on its own.
  selected: controlled,
  onSelect,
  expanded = false,
  bare = false,
}: {
  fieldName?: string;
  initialItems?: LapseSelection[];
  takenIds?: string[];
  selected?: LapseSelection[];
  onSelect?: (next: LapseSelection[]) => void;
  expanded?: boolean;
  bare?: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  const [items, setItems] = useState<LapsePickerItem[]>([]);
  const [internal, setInternal] = useState<LapseSelection[]>(initialItems);
  const selected = controlled ?? internal;
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "error" | "unlinked" | "unconfigured">(
    expanded ? "loading" : "idle",
  );
  const [error, setError] = useState<string | null>(null);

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

  async function load(nextCursor?: string) {
    try {
      applyPage(await fetchPage(nextCursor), nextCursor);
    } catch {
      setStatus("error");
      setError("Couldn't reach Lapse. Try again.");
    }
  }

  useEffect(() => {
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
    const next = selected.some((s) => s.id === item.id)
      ? selected.filter((s) => s.id !== item.id)
      : selected.length >= 8
        ? selected
        : [...selected, item];
    if (onSelect) onSelect(next);
    else setInternal(next);
  }

  return (
    <div className="jrnl-lapse">
      {!bare && (
        <input type="hidden" name={fieldName} value={selected.map((s) => s.id).join(",")} />
      )}
      {!expanded && (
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
      )}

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
              Lapse linking is not set up in this environment yet. Attach a lapse once the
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
              No published lapses yet. Record one in Lapse, then come back.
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
                        className={
                          active ? "jrnl-lapse-card jrnl-lapse-card--on" : "jrnl-lapse-card"
                        }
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
