"use client";

import { useEffect, useRef, useState } from "react";
import { advanceTicketCut } from "./ticketCut";

export default function TicketStub({
  title,
  status,
  pending,
  onCut,
}: {
  title: string;
  status: string;
  pending: boolean;
  // A completed tear doesn't have to submit — the card opens a confirmation
  // instead — so a void return is a valid outcome and leaves the stub torn.
  // The card re-keys this component to put the perforation back.
  onCut: () => void | Promise<{ error?: string } | undefined>;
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
    timer.current = setTimeout(async () => {
      const result = await onCut();
      if (result?.error) {
        // Submission failed — the stub flies back onto the ticket.
        setTorn(false);
      }
      setProgress(null);
      cutting.current = false;
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420);
  }

  return (
    <div
      className="boarding-stub"
      data-torn={torn}
      data-cutting={progress !== null && !torn}
      data-pending={pending}
      style={{ "--cut-progress": progress ?? 0 } as React.CSSProperties}
    >
      <div
        className="boarding-seam"
        aria-hidden="true"
        onPointerDown={(event) => {
          if (cutting.current || pending || !event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          const bounds = event.currentTarget.getBoundingClientRect();
          const y = (event.clientY - bounds.top) / bounds.height;
          if (y > 0.15) return; // cuts only start at the top of the perforation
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
      <button
        type="button"
        className="boarding-stub-paper boarding-stub-action"
        onClick={() => void completeCut()}
        disabled={torn || pending}
        aria-label={`Cut the ticket to submit ${title} for review`}
        aria-haspopup="dialog"
        title="Click and drag down the dotted line to cut — this submits the project"
      >
        <span className="boarding-label">Embassy</span>
        <span className="boarding-stub-caption">Cut to submit</span>
        <span className="boarding-stub-arrow" aria-hidden="true">↓</span>
      </button>
    </div>
  );
}
