"use client";

import { useState, type ReactNode } from "react";

export type LandingFaqItem = { question: string; answer: ReactNode };

/**
 * Smooth-sheet FAQ. Grid-rows 0fr → 1fr transition (no height measuring,
 * no layout jump); the plus pops with a spring to ×. Multiple rows may be
 * open; all closed by default to match the old <details> behaviour.
 */
export default function LandingFaq({ items }: { items: LandingFaqItem[] }) {
  const [open, setOpen] = useState<Set<number>>(new Set());

  const toggle = (i: number) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <div className="embassy-faqs">
      {items.map((faq, i) => {
        const isOpen = open.has(i);
        return (
          <div
            className={`embassy-faq${isOpen ? " is-open" : ""}`}
            key={faq.question}
          >
            <button
              type="button"
              className="embassy-faq__trigger"
              aria-expanded={isOpen}
              aria-controls={`embassy-faq-panel-${i}`}
              id={`embassy-faq-trigger-${i}`}
              onClick={() => toggle(i)}
            >
              <span className="embassy-faq__num">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="embassy-faq__q">{faq.question}</span>
              <b className="embassy-faq__plus" aria-hidden="true">
                +
              </b>
            </button>
            <div
              id={`embassy-faq-panel-${i}`}
              role="region"
              aria-labelledby={`embassy-faq-trigger-${i}`}
              className="embassy-faq__panel"
            >
              <div className="embassy-faq__inner">
                <p>{faq.answer}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
