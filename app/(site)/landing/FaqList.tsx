"use client";

import { useState, type ReactNode } from "react";

export type FaqItem = { question: string; answer: ReactNode };

/**
 * FAQ accordion. First row open by default. The icon is a 32px navy square;
 * only the yellow plus glyph rotates (45deg), never the box. The open row
 * gets the yellow background; the panel animates 0fr → 1fr in 200ms.
 */
export default function FaqList({ items }: { items: FaqItem[] }) {
  const [open, setOpen] = useState<Set<number>>(() => new Set([0]));

  const toggle = (i: number) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <ul className="rw-faq">
      {items.map((item, i) => {
        const isOpen = open.has(i);
        return (
          <li className={`rw-faq__row${isOpen ? " is-open" : ""}`} key={item.question}>
            <h3 style={{ margin: 0, fontSize: "inherit" }}>
              <button
                type="button"
                className="rw-faq__trigger"
                aria-expanded={isOpen}
                aria-controls={`rw-faq-panel-${i}`}
                id={`rw-faq-trigger-${i}`}
                onClick={() => toggle(i)}
              >
                <span className="rw-faq__num">{String(i + 1).padStart(2, "0")}</span>
                <span className="rw-faq__q">{item.question}</span>
                <span className="rw-faq__icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 16 16" focusable="false">
                    <line x1="8" y1="2" x2="8" y2="14" stroke="currentColor" strokeWidth="2" />
                    <line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" strokeWidth="2" />
                  </svg>
                </span>
              </button>
            </h3>
            <div
              id={`rw-faq-panel-${i}`}
              role="region"
              aria-labelledby={`rw-faq-trigger-${i}`}
              className="rw-faq__panel"
            >
              <div className="rw-faq__inner">
                <p className="rw-faq__answer">{item.answer}</p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
