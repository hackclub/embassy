"use client";

import { useEffect, useRef, useState } from "react";
import { advanceTicketCut } from "./ticketCut";
import { notifyShipDemoTorn } from "./shipDemoIntent";

export default function TicketStub({
  title,
  pending,
  onCut,
  settled,
}: {
  title: string;
  pending: boolean;
  onCut: () => void | Promise<{ error?: string } | undefined>;
  settled?: { tone: "sent" | "unsent"; label: string } | null;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const [torn, setTorn] = useState(false);
  const dragging = useRef(false);
  const progressRef = useRef<number | null>(null);
  const cutting = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function completeCut() {
    if (cutting.current || pending) return;
    cutting.current = true;
    dragging.current = false;
    setProgress(1);
    setTorn(true);
    const demo =
      typeof document !== "undefined" && document.body.dataset.tourShipDemo === "yes";
    timer.current = setTimeout(async () => {
      if (demo) {
        setTorn(false);
        setProgress(null);
        cutting.current = false;
        notifyShipDemoTorn();
        return;
      }
      const result = await onCut();
      if (result?.error) {
        setTorn(false);
      }
      setProgress(null);
      cutting.current = false;
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420);
  }

  return (
    <div
      className="boarding-stub"
      data-tour="ticket-stub"
      data-torn={torn}
      data-cutting={progress !== null && !torn}
      data-pending={pending}
      data-locked={Boolean(settled) || undefined}
      data-tone={settled?.tone}
      style={{ "--cut-progress": progress ?? 0 } as React.CSSProperties}
    >
      <div
        className="boarding-seam"
        aria-hidden="true"
        onPointerDown={(event) => {
          if (cutting.current || pending || settled || !event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          const bounds = event.currentTarget.getBoundingClientRect();
          const y = (event.clientY - bounds.top) / bounds.height;
          if (y > 0.15) return;
          dragging.current = true;
          progressRef.current = Math.max(0, y);
          setProgress(progressRef.current);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!dragging.current) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          const next = advanceTicketCut(progressRef.current, (event.clientY - bounds.top) / bounds.height);
          progressRef.current = next;
          setProgress(next);
          if (next === 1) void completeCut();
        }}
        onPointerCancel={() => {
          dragging.current = false;
          if (!cutting.current) setProgress(null);
        }}
        onLostPointerCapture={() => {
          dragging.current = false;
          if (!cutting.current) setProgress(null);
        }}
        onPointerUp={() => {
          if (dragging.current && !cutting.current) {
            dragging.current = false;
            progressRef.current = null;
            setProgress(null);
          }
        }}
      >
        <span className="boarding-cut-line" />
        <span className="boarding-scissors" aria-hidden="true">✂</span>
      </div>
      {settled ? (
        <div className="boarding-stub-paper boarding-stub-settled">
          <span className="boarding-label">Embassy</span>
          <span className="boarding-stub-caption">{settled.label}</span>
        </div>
      ) : (
        <button
          type="button"
          className="boarding-stub-paper boarding-stub-action"
          onClick={() => void completeCut()}
          disabled={torn || pending}
          aria-label={`Cut the ticket to submit ${title} for review`}
          aria-haspopup="dialog"
          title="Click and drag down the dotted line to cut. This submits the project"
        >
          <span className="boarding-label">Embassy</span>
          <span className="boarding-stub-caption">Cut to submit</span>
          <span className="boarding-stub-arrow" aria-hidden="true">↓</span>
        </button>
      )}
    </div>
  );
}
